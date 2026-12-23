import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ProgressProvider } from '../app/ProgressProvider.tsx';
import { createProgressStore } from '../app/progressStore.ts';
import { createPokedexIndex, pokedexIndex } from '../data/pokedexIndex.ts';
import { createEmptyProgress } from '../domain/progression/record.ts';
import type { Discovery, ProgressData } from '../domain/progression/types.ts';
import type { ProgressRepository } from '../persistence/localRepository.ts';
import { PokedexPage } from './PokedexPage.tsx';

const found = (id: number, at: string, times: number, modes: Discovery['modes']): Discovery => ({
  pokemonId: id,
  firstDiscoveredAt: '2026-11-01T08:00:00.000Z',
  lastDiscoveredAt: at,
  timesDiscovered: times,
  modes,
});

/** Bulbasaur, Charmander, Pikachu and Mewtwo are discovered. Everything else is not. */
function seeded(): ProgressData {
  const data = createEmptyProgress('2026-11-01T00:00:00.000Z', 'p');
  data.discoveries = {
    1: found(1, '2026-11-01T08:00:00.000Z', 1, ['daily']),
    4: found(4, '2026-11-05T10:00:00.000Z', 5, ['practice']),
    25: found(25, '2026-11-03T10:00:00.000Z', 2, ['daily', 'practice']),
    150: found(150, '2026-11-02T10:00:00.000Z', 1, ['practice']),
  };
  return data;
}

/**
 * A 12-Pokémon Pokédex: nine from Generation I, one from II and two from IX. Drawing all 1,025 tiles
 * in a simulated browser takes seconds, so only the tests about the full list do it.
 */
const SMALL_IDS = [1, 2, 3, 4, 7, 25, 100, 133, 150, 152, 906, 1025];
const small = createPokedexIndex(pokedexIndex.entries.filter((e) => SMALL_IDS.includes(e.id)));

function renderPokedex(
  data: ProgressData = createEmptyProgress('2026-11-01T00:00:00.000Z', 'p'),
  index = small,
) {
  const repo: ProgressRepository = { mode: 'persistent', load: () => data, save() {} };
  return render(
    <ProgressProvider store={createProgressStore(repo)}>
      <PokedexPage index={index} />
    </ProgressProvider>,
  );
}

const tiles = () => within(screen.getByRole('list', { name: 'Pokémon' })).getAllByRole('listitem');
const tileNames = () =>
  tiles().map((t) => within(t).getByRole('button').getAttribute('aria-label'));
const status = () => screen.getByText(/^Showing \d+ of \d+$/).textContent;

// Slow by nature, so these get longer than the usual 5 s on a busy CI machine.
describe('PokedexPage: the full list, nothing found yet', { timeout: 20_000 }, () => {
  it('lists all 1025 Pokémon as undiscovered, with no names', () => {
    renderPokedex(undefined, pokedexIndex);
    expect(tiles()).toHaveLength(1025);
    expect(screen.getAllByText('???')).toHaveLength(1025);
    expect(screen.getByText(/of 1025 discovered \(0%\)/)).toBeInTheDocument();
    expect(status()).toBe('Showing 1025 of 1025');
  });

  it('never prints the name of an undiscovered Pokémon anywhere in the page', () => {
    const { container } = renderPokedex(undefined, pokedexIndex);
    for (const name of ['Bulbasaur', 'Pikachu', 'Eevee', 'Mewtwo', 'Charizard', 'Pecharunt']) {
      expect(container.textContent).not.toContain(name);
      expect(container.innerHTML).not.toContain(name);
    }
  });

  it('labels undiscovered tiles by number only', () => {
    renderPokedex();
    expect(screen.getByRole('button', { name: '#0025 undiscovered' })).toBeInTheDocument();
  });
});

describe('PokedexPage: discoveries', () => {
  it('shows names for discovered Pokémon and hides the rest', () => {
    const { container } = renderPokedex(seeded());
    for (const name of ['Bulbasaur', 'Charmander', 'Pikachu', 'Mewtwo']) {
      expect(
        screen.getByRole('button', { name: new RegExp(`^#\\d{4} ${name}$`) }),
      ).toBeInTheDocument();
    }
    expect(screen.getAllByText('???')).toHaveLength(8);
    expect(container.textContent).not.toContain('Eevee');
    expect(container.textContent).not.toContain('Squirtle');
  });

  it('shows the completion percentage and generation progress', () => {
    renderPokedex(seeded());
    expect(screen.getByText(/of 12 discovered \(33\.3%\)/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Collection completion' })).toHaveAttribute(
      'aria-valuenow',
      '33.3',
    );
    expect(screen.getByRole('button', { name: 'Gen I · 4/9' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gen IX · 0/2' })).toBeInTheDocument();
  });
});

describe('PokedexPage: filters', () => {
  it('shows only discovered, or only undiscovered, Pokémon', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('radio', { name: 'Discovered' }));
    expect(tiles()).toHaveLength(4);
    expect(status()).toBe('Showing 4 of 12');
    await user.click(screen.getByRole('radio', { name: 'Undiscovered' }));
    expect(tiles()).toHaveLength(8);
    await user.click(screen.getByRole('radio', { name: 'All' }));
    expect(tiles()).toHaveLength(12);
  });

  it('filters by generation, from the menu or the progress chips', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.selectOptions(screen.getByLabelText('Generation'), 'Generation IX');
    expect(tiles()).toHaveLength(2);

    await user.selectOptions(screen.getByLabelText('Generation'), 'All');
    const chip = screen.getByRole('button', { name: 'Gen I · 4/9' });
    await user.click(chip);
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(tiles()).toHaveLength(9);
    await user.click(chip);
    expect(tiles()).toHaveLength(12);
  });

  it('filters by type', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('radio', { name: 'Discovered' }));
    await user.selectOptions(screen.getByLabelText('Type'), 'Fire');
    expect(tileNames()).toEqual(['#0004 Charmander']);
    await user.selectOptions(screen.getByLabelText('Type'), 'Poison');
    expect(tileNames()).toEqual(['#0001 Bulbasaur']);
  });

  it('combines filters and can reset them all', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    expect(screen.queryByRole('button', { name: /Reset filters/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Undiscovered' }));
    await user.selectOptions(screen.getByLabelText('Generation'), 'Generation I');
    await user.selectOptions(screen.getByLabelText('Type'), 'Electric');
    expect(tiles().length).toBeGreaterThan(0);
    expect(tileNames().join()).not.toContain('Pikachu');
    await user.click(screen.getByRole('button', { name: /Reset filters/ }));
    expect(tiles()).toHaveLength(12);
    expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('radio', { name: 'Discovered' }));
    await user.selectOptions(screen.getByLabelText('Generation'), 'Generation IX');
    expect(screen.getByText('No Pokémon match these filters.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Pokémon' })).not.toBeInTheDocument();
    expect(status()).toBe('Showing 0 of 12');
  });
});

describe('PokedexPage: search', () => {
  it('finds discovered Pokémon by name', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'pika');
    expect(tileNames()).toEqual(['#0025 Pikachu']);
  });

  it('does not find undiscovered Pokémon by name', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'eevee');
    expect(screen.getByText('No Pokémon match these filters.')).toBeInTheDocument();
  });

  it('finds any Pokémon by number', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), '#133');
    expect(tileNames()).toEqual(['#0133 undiscovered']);
  });
});

describe('PokedexPage: sorting', () => {
  it('sorts discovered Pokémon by name, the rest after them by number', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.selectOptions(screen.getByLabelText('Sort'), 'Name, Z to A');
    expect(tileNames().slice(0, 6)).toEqual([
      '#0025 Pikachu',
      '#0150 Mewtwo',
      '#0004 Charmander',
      '#0001 Bulbasaur',
      '#0002 undiscovered',
      '#0003 undiscovered',
    ]);
  });

  it('puts the newest discovery first', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.selectOptions(screen.getByLabelText('Sort'), 'Recently discovered');
    expect(tileNames()[0]).toBe('#0004 Charmander');
  });

  it('can list from the highest number', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.selectOptions(screen.getByLabelText('Sort'), 'Number, high to low');
    expect(tileNames()[0]).toBe('#1025 undiscovered');
  });
});

describe('PokedexPage: details', () => {
  it('shows when and how a discovered Pokémon was identified', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('button', { name: '#0025 Pikachu' }));
    const dialog = screen.getByRole('dialog', { name: '#0025 Pikachu' });
    expect(within(dialog).getByRole('heading', { name: 'Pikachu' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('electric');
    expect(dialog).toHaveTextContent('Generation 1');
    expect(dialog).toHaveTextContent('First discovered1 November 2026');
    expect(dialog).toHaveTextContent('Last discovered3 November 2026');
    expect(dialog).toHaveTextContent('Times identified2');
    expect(dialog).toHaveTextContent('Discovered inDaily Silhouette and Practice');
  });

  it('shows legendary and mythical badges', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('button', { name: '#0150 Mewtwo' }));
    expect(within(screen.getByRole('dialog')).getByText('Legendary')).toBeInTheDocument();
  });

  it('keeps an undiscovered Pokémon a mystery, without its name or types', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('button', { name: '#0133 undiscovered' }));
    const dialog = screen.getByRole('dialog', { name: '#0133 undiscovered' });
    expect(within(dialog).getByRole('heading', { name: 'Undiscovered' })).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/Eevee|normal|Generation/i);
    expect(within(dialog).getByRole('link', { name: /Daily challenge/ })).toHaveAttribute(
      'href',
      '#/daily',
    );
    expect(within(dialog).getByRole('link', { name: 'Practice' })).toHaveAttribute(
      'href',
      '#/practice',
    );
  });

  it('closes with Escape and returns focus to the tile', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    const tile = screen.getByRole('button', { name: '#0025 Pikachu' });
    await user.click(tile);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tile).toHaveFocus();
  });

  it('closes with the close button and by clicking outside', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('button', { name: '#0025 Pikachu' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '#0025 Pikachu' }));
    const backdrop = screen.getByRole('dialog').parentElement!;
    await user.pointer({ target: backdrop, keys: '[MouseLeft]' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps Tab inside the open panel', async () => {
    const user = userEvent.setup();
    renderPokedex(seeded());
    await user.click(screen.getByRole('button', { name: '#0133 undiscovered' }));
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });
});
