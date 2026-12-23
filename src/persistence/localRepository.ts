import { createEmptyProgress } from '../domain/progression/record.ts';
import type { ProgressData } from '../domain/progression/types.ts';
import { newId } from '../lib/id.ts';
import { migrateToCurrent } from './migrations.ts';

export const STORAGE_KEY = 'silhoudex:v1:progress';
const BACKUP_PREFIX = 'silhoudex:backup:';

/**
 *  - persistent: saved in LocalStorage.
 *  - memory: LocalStorage is blocked, so progress lasts only until the page closes.
 *  - read-only: stored data came from a newer version of the app; it is left untouched.
 */
export type StorageMode = 'persistent' | 'memory' | 'read-only';

/** The only door to stored progress. A backend version can replace this later. */
export interface ProgressRepository {
  readonly mode: StorageMode;
  load(): ProgressData;
  save(data: ProgressData): void;
  /** Calls back with the progress another open tab has just saved. Returns a function to stop. */
  onExternalChange?(listener: (data: ProgressData) => void): () => void;
}

export interface LocalRepositoryOptions {
  storage?: Storage;
  now?: () => string;
  playerId?: () => string;
  /** Makes room when storage is full, by dropping things that can be downloaded again. */
  freeSpace?: () => void;
}

function getStorage(storage?: Storage): Storage | null {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) return null;
    const probe = 'silhoudex:probe';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

export function createLocalRepository(options: LocalRepositoryOptions = {}): ProgressRepository {
  const now = options.now ?? (() => new Date().toISOString());
  const playerId = options.playerId ?? newId;
  const store = getStorage(options.storage);
  let mode: StorageMode = store ? 'persistent' : 'memory';

  /** Keeps a copy of data we cannot read, so nothing is ever silently lost. */
  const backUp = (raw: string): boolean => {
    try {
      store?.setItem(`${BACKUP_PREFIX}${Date.now()}`, raw);
      return true;
    } catch {
      return false; // best effort
    }
  };

  const save = (data: ProgressData) => {
    if (!store || mode === 'read-only') return;
    const json = JSON.stringify(data);
    try {
      try {
        store.setItem(STORAGE_KEY, json);
      } catch {
        options.freeSpace?.();
        store.setItem(STORAGE_KEY, json);
      }
      mode = 'persistent';
    } catch {
      mode = 'memory'; // storage became unavailable, or is still full
    }
  };

  return {
    get mode() {
      return mode;
    },
    save,
    onExternalChange(listener) {
      const onStorage = (event: StorageEvent) => {
        if (event.key !== STORAGE_KEY || event.newValue === null) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(event.newValue);
        } catch {
          return;
        }
        const result = migrateToCurrent(parsed, { now: now(), playerId: playerId() });
        if (result.status === 'ok') listener(result.data);
      };
      window.addEventListener('storage', onStorage);
      return () => window.removeEventListener('storage', onStorage);
    },
    load() {
      const fresh = () => createEmptyProgress(now(), playerId());
      /** Moves unreadable data aside, so the next visit does not find it and copy it again. */
      const startOver = (unreadable: string) => {
        const data = fresh();
        if (backUp(unreadable)) save(data);
        return data;
      };
      if (!store) return fresh();
      let raw: string | null;
      try {
        raw = store.getItem(STORAGE_KEY);
      } catch {
        mode = 'memory';
        return fresh();
      }
      if (raw === null) return fresh();

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return startOver(raw);
      }

      const result = migrateToCurrent(parsed, { now: now(), playerId: playerId() });
      if (result.status === 'ok') {
        if (result.migrated) {
          backUp(raw); // keep the pre-upgrade copy
          save(result.data);
        }
        return result.data;
      }
      if (result.status === 'future') {
        mode = 'read-only';
        return fresh();
      }
      return startOver(raw);
    },
  };
}
