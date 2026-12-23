import type { ProgressStore } from '../app/progressStore.ts';
import { migrateToCurrent } from '../persistence/migrations.ts';
import { newId } from '../lib/id.ts';
import type { CloudBackend, CloudUser, SignInOutcome } from './types.ts';

export type CloudStatus = 'signed-out' | 'signing-in' | 'syncing' | 'synced' | 'error';

export interface CloudState {
  status: CloudStatus;
  user: CloudUser | null;
  /** A plain-language note for the player when something needs their attention. */
  message: string;
  lastSyncedAt: string | null;
}

export interface CloudController {
  getState(): CloudState;
  subscribe(listener: () => void): () => void;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  /** Pulls the latest cloud progress and pushes this device's, if signed in. */
  refresh(): void;
  /** Saves a change that is still waiting for its pause, for when the page may be about to close. */
  flush(): void;
  /** Starts watching the sign-in and the player's progress. Returns a function that stops it. */
  start(): () => void;
}

/** Remembers which account this device's progress belongs to. */
export interface OwnerMemory {
  get(): string | null;
  set(uid: string): void;
}

const OWNER_KEY = 'silhoudex:v1:cloud-owner';

/** The default memory: LocalStorage, which can be blocked, so every access is guarded. */
export const localOwnerMemory: OwnerMemory = {
  get() {
    try {
      return localStorage.getItem(OWNER_KEY);
    } catch {
      return null;
    }
  },
  set(uid) {
    try {
      localStorage.setItem(OWNER_KEY, uid);
    } catch {
      // Without it the device simply cannot tell accounts apart.
    }
  },
};

export interface SyncOptions {
  owner?: OwnerMemory;
  /** How long to wait after the last change before saving, so a burst becomes one write. */
  debounceMs?: number;
  now?: () => string;
}

/** Firestore waits for a connection rather than failing without one, so waiting has to be limited. */
const REPLY_TIMEOUT_MS = 15_000;
/** Signing out waits only this long for a last save. The progress stays on the device either way. */
const SIGN_OUT_WAIT_MS = 5000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The cloud did not answer in time')), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

const SIGN_IN_MESSAGES: Record<Exclude<SignInOutcome, 'signed-in'>, string> = {
  cancelled: '',
  blocked: 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
  offline: 'Could not reach Google. Check your connection and try again.',
};
const SIGN_IN_FAILED = 'Sign-in did not work. Please try again in a moment.';
const OFFLINE = 'Could not reach the cloud. Your progress is still saved on this device.';

/**
 * Keeps the player's progress in sync with the cloud while they are signed in:
 * when they sign in it merges the cloud copy into this device and saves the result back, and after
 * that every change is saved (after a short pause). Signed out, nothing leaves the device.
 */
export function createSyncController(
  store: ProgressStore,
  backend: CloudBackend,
  options: SyncOptions = {},
): CloudController {
  const debounceMs = options.debounceMs ?? 2000;
  const now = options.now ?? (() => new Date().toISOString());
  const owner = options.owner ?? localOwnerMemory;

  let state: CloudState = { status: 'signed-out', user: null, message: '', lastSyncedAt: null };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<CloudState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  let uid: string | null = null;
  /** True when the cloud copy must not be overwritten (it is unreadable or from a newer version). */
  let blocked = false;
  /**
   * True once this sign-in's cloud copy has been merged in. Until then this device's progress must
   * not be saved over the cloud one, which it may know nothing about.
   */
  let ready = false;
  /** The settings the cloud is known to have. Different ones on this device are a newer choice. */
  let savedSettings = store.getSnapshot().settings;
  /** The account this device's progress has been claimed for during this session. */
  let claimedFor: string | null = null;
  /** True while a cloud copy is being merged in, so that merge is not itself saved as a change. */
  let applyingRemote = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();
  const run = (task: () => Promise<void>) => {
    queue = queue.then(task, task);
    return queue;
  };

  const block = (message: string) => {
    blocked = true;
    set({ status: 'error', message });
  };

  /**
   * Merges the cloud copy into this device. 'blocked' means it must not be overwritten, and
   * 'stale' means the player signed out or switched while it was loading, so nothing was applied.
   */
  async function pull(id: string): Promise<'ok' | 'blocked' | 'stale'> {
    const json = await withTimeout(backend.load(id), REPLY_TIMEOUT_MS);
    if (uid !== id) return 'stale';
    if (json === null) return 'ok';
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      block('Your saved cloud progress could not be read, so it was left as it is.');
      return 'blocked';
    }
    const result = migrateToCurrent(parsed, { now: now(), playerId: newId() });
    if (result.status === 'future') {
      block(
        'Your cloud progress comes from a newer version of SilhouDex. Reload the page to update.',
      );
      return 'blocked';
    }
    if (result.status === 'invalid') {
      block('Your saved cloud progress could not be read, so it was left as it is.');
      return 'blocked';
    }
    applyingRemote = true;
    try {
      const keepSettings = store.getSnapshot().settings !== savedSettings;
      store.mergeRemote(result.data, { keepSettings });
      if (!keepSettings) savedSettings = store.getSnapshot().settings;
    } finally {
      applyingRemote = false;
    }
    return 'ok';
  }

  async function push(id: string) {
    const snapshot = store.getSnapshot();
    await withTimeout(backend.save(id, JSON.stringify(snapshot)), REPLY_TIMEOUT_MS);
    if (uid === id) savedSettings = snapshot.settings;
  }

  /** Progress on a device that belonged to another account is not carried into this one. */
  function claimDevice(id: string) {
    if (claimedFor === id) return;
    const previous = owner.get();
    if (previous && previous !== id) {
      applyingRemote = true;
      try {
        store.reset();
        savedSettings = store.getSnapshot().settings;
      } finally {
        applyingRemote = false;
      }
    }
    owner.set(id);
    claimedFor = id;
  }

  async function sync(id: string) {
    set({ status: 'syncing', message: '' });
    try {
      claimDevice(id);
      if ((await pull(id)) !== 'ok') return;
      ready = true;
      await push(id);
      if (uid === id) set({ status: 'synced', lastSyncedAt: now(), message: '' });
    } catch {
      if (uid === id) set({ status: 'error', message: OFFLINE });
    }
  }

  async function flush() {
    clearTimeout(timer);
    timer = undefined;
    const id = uid;
    if (!id || blocked || !ready) return;
    try {
      await push(id);
      if (uid === id) set({ status: 'synced', lastSyncedAt: now(), message: '' });
    } catch {
      if (uid === id) set({ status: 'error', message: OFFLINE });
    }
  }

  const onStoreChange = () => {
    if (!uid || blocked || applyingRemote) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const id = uid;
      if (!id) return;
      // Before the cloud copy has been merged in, try that again instead of saving over it.
      void run(ready ? flush : () => sync(id));
    }, debounceMs);
  };

  const onAuthChange = (user: CloudUser | null) => {
    clearTimeout(timer);
    timer = undefined;
    blocked = false;
    ready = false;
    if (!user) {
      uid = null;
      claimedFor = null;
      set({ status: 'signed-out', user: null, message: '', lastSyncedAt: null });
      return;
    }
    uid = user.uid;
    // On a new sign-in the account's saved choices win over whatever this device had.
    savedSettings = store.getSnapshot().settings;
    set({ user, status: 'syncing', message: '' });
    void run(() => sync(user.uid));
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async signIn() {
      set({ status: 'signing-in', message: '' });
      try {
        const outcome = await backend.signIn();
        if (outcome !== 'signed-in') {
          set({ status: 'signed-out', message: SIGN_IN_MESSAGES[outcome] });
        }
      } catch {
        set({ status: 'signed-out', message: SIGN_IN_FAILED });
      }
    },
    async signOut() {
      // Save anything still waiting, so signing out never loses the last few moves.
      if (timer) await withTimeout(run(flush), SIGN_OUT_WAIT_MS).catch(() => {});
      await backend.signOut();
    },
    refresh() {
      if (uid) {
        const id = uid;
        blocked = false;
        void run(() => sync(id));
      }
    },
    flush() {
      if (timer) void run(flush);
    },
    start() {
      const stopWatchingStore = store.subscribe(onStoreChange);
      const stopWatchingAuth = backend.onAuthChange(onAuthChange);
      return () => {
        clearTimeout(timer);
        timer = undefined;
        stopWatchingStore();
        stopWatchingAuth();
      };
    },
  };
}
