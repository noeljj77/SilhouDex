import { useState, type ReactNode } from 'react';
import { createDetailsCache } from '../data/pokeapi/cache.ts';
import { createLocalRepository } from '../persistence/localRepository.ts';
import { ProgressContext, createProgressStore, type ProgressStore } from './progressStore.ts';

/** Provides the player's progress to the app. Pass `store` in tests; otherwise LocalStorage is used. */
export function ProgressProvider({
  store,
  children,
}: {
  store?: ProgressStore;
  children: ReactNode;
}) {
  const [value] = useState(
    () =>
      store ??
      createProgressStore(
        // Saved Pokémon details can fill the browser's storage. Progress matters more.
        createLocalRepository({ freeSpace: () => createDetailsCache().clear() }),
      ),
  );
  return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
}
