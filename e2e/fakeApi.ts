import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const json = (path: string) => JSON.parse(read(path).toString('utf-8'));

const { species, pokemon } = json('../src/test/fixtures/pokeapi/bulbasaur.json');
const artwork = read('./fixtures/artwork.png');
const { entries } = json('../src/data/pokedex-index.json') as {
  entries: { id: number; name: string; slug: string }[];
};
const API = 'https://pokeapi.co/api/v2';

/** A real PokéAPI answer (Bulbasaur's), given the number and name of the Pokémon asked for. */
function answer(resource: string, id: number): unknown {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return null;
  if (resource === 'pokemon') return { ...pokemon, id, name: entry.slug };
  if (resource === 'pokemon-species') {
    return {
      ...species,
      id,
      name: entry.slug,
      names: [{ name: entry.name, language: { name: 'en' } }],
      varieties: [
        { is_default: true, pokemon: { name: entry.slug, url: `${API}/pokemon/${id}/` } },
      ],
      evolution_chain: null,
    };
  }
  return null;
}

/**
 * Stands in for PokéAPI and its image host, so the tests need no outside service. Every Pokémon gets
 * the same made-up picture. Set E2E_LIVE=1 to use the real thing.
 */
export async function fakePokeApi(page: Page) {
  if (process.env.E2E_LIVE) return;
  const headers = { 'access-control-allow-origin': '*' };
  await page.route(`${API}/**`, (route) => {
    const [resource = '', id] = route
      .request()
      .url()
      .slice(API.length + 1)
      .split('/');
    const body = answer(resource, Number(id));
    return body
      ? route.fulfill({ json: body, headers })
      : route.fulfill({ status: 404, headers, body: 'Not found' });
  });
  await page.route('https://raw.githubusercontent.com/PokeAPI/**', (route) =>
    route.fulfill({ body: artwork, contentType: 'image/png', headers }),
  );
}
