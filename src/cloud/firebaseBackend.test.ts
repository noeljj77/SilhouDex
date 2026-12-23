import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudUser } from './types.ts';

// Firebase itself is replaced: these tests are about how the app uses it.
const auth = vi.hoisted(() => ({
  getAuth: vi.fn(() => 'auth'),
  onAuthStateChanged: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
  GoogleAuthProvider: class {},
}));
const firestore = vi.hoisted(() => ({
  initializeFirestore: vi.fn(() => 'db'),
  doc: vi.fn((...path: unknown[]) => path.slice(1).join('/')),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
}));
vi.mock('firebase/app', () => ({ getApps: () => [], initializeApp: () => 'app' }));
vi.mock('firebase/auth', () => auth);
vi.mock('firebase/firestore', () => firestore);

/** A fresh copy each time, because the module remembers what it has loaded. */
async function newBackend(usedBefore = true) {
  vi.resetModules();
  return (await import('./firebaseBackend.ts')).createFirebaseBackend({ usedBefore });
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.getAuth.mockReturnValue('auth');
  firestore.initializeFirestore.mockReturnValue('db');
  firestore.doc.mockImplementation((...path) => path.slice(1).join('/'));
});

describe('signing in', () => {
  it.each([
    ['auth/popup-closed-by-user', 'cancelled'],
    ['auth/cancelled-popup-request', 'cancelled'],
    ['auth/popup-blocked', 'blocked'],
    ['auth/network-request-failed', 'offline'],
  ])('turns %s into "%s"', async (code, outcome) => {
    auth.signInWithPopup.mockRejectedValue(Object.assign(new Error(code), { code }));
    expect(await (await newBackend()).signIn()).toBe(outcome);
  });

  it('reports success, and passes on anything it does not recognise', async () => {
    const backend = await newBackend();
    auth.signInWithPopup.mockResolvedValueOnce({});
    expect(await backend.signIn()).toBe('signed-in');
    const odd = Object.assign(new Error('odd'), { code: 'auth/internal-error' });
    auth.signInWithPopup.mockRejectedValueOnce(odd);
    await expect(backend.signIn()).rejects.toBe(odd);
  });
});

describe('watching who is signed in', () => {
  const ash = { uid: 'u1', displayName: 'Ash', photoURL: 'https://img/a.png' };

  it('describes the player, with a stand-in for a missing name', async () => {
    const seen: (CloudUser | null)[] = [];
    (await newBackend()).onAuthChange((user) => seen.push(user));
    await vi.waitFor(() => expect(auth.onAuthStateChanged).toHaveBeenCalled());
    const report = auth.onAuthStateChanged.mock.calls[0]![1];
    report(ash);
    report({ uid: 'u2', displayName: null, photoURL: null });
    report(null);
    expect(seen).toEqual([
      { uid: 'u1', name: 'Ash', photoUrl: 'https://img/a.png' },
      { uid: 'u2', name: 'Trainer', photoUrl: null },
      null,
    ]);
  });

  it('waits for a quiet moment on a device that has never signed in', async () => {
    let quiet: () => void = () => {};
    vi.stubGlobal('requestIdleCallback', (task: () => void) => (quiet = task));
    (await newBackend(false)).onAuthChange(() => {});
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(auth.getAuth).not.toHaveBeenCalled();
    quiet();
    await vi.waitFor(() => expect(auth.onAuthStateChanged).toHaveBeenCalled());
    vi.unstubAllGlobals();
  });

  it('never starts when it was stopped before Firebase had loaded', async () => {
    const backend = await newBackend();
    backend.onAuthChange(() => {})();
    await backend.signOut(); // waits for the same download
    expect(auth.onAuthStateChanged).not.toHaveBeenCalled();
  });
});

describe('saved progress', () => {
  it('is read from and written to the player’s own document', async () => {
    const backend = await newBackend();
    firestore.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ data: '{"a":1}' }) });
    expect(await backend.load('u1')).toBe('{"a":1}');
    expect(firestore.getDoc).toHaveBeenCalledWith('users/u1');
    await backend.save('u1', '{}');
    expect(firestore.setDoc).toHaveBeenCalledWith('users/u1', {
      data: '{}',
      updatedAt: expect.any(Number),
    });
  });

  it.each([
    ['there is no document', { exists: () => false, data: () => undefined }],
    ['the document holds something else', { exists: () => true, data: () => ({ data: 5 }) }],
  ])('is null when %s', async (_, snapshot) => {
    firestore.getDoc.mockResolvedValue(snapshot);
    expect(await (await newBackend()).load('u1')).toBeNull();
  });
});
