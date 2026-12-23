import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { reloadStaleBuild } from './reloadStaleBuild.ts';

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

function Boom(): never {
  throw new Error('kaboom');
}

describe('ErrorBoundary', () => {
  it('shows a friendly screen instead of a blank page when something crashes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong');
    expect(alert).toHaveTextContent('Your progress is saved on this device');
    expect(screen.getByRole('link', { name: 'Back to the Daily game' })).toHaveAttribute(
      'href',
      '#/daily',
    );
    expect(screen.queryByText('kaboom')).not.toBeInTheDocument(); // no technical details for players
  });

  it('reloads the page on request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reload the page' }));
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('tries the page again from "Back to the Daily game", even on the Daily page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const Flaky = () => (broken ? <Boom /> : <p>Working again</p>);
    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    broken = false;
    await userEvent.click(screen.getByRole('link', { name: 'Back to the Daily game' }));
    expect(screen.getByText('Working again')).toBeInTheDocument();
  });

  it('logs the error for developers', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(log.mock.calls.some((call) => String(call[0]).includes('unexpected error'))).toBe(true);
  });

  it('renders its children when nothing is wrong', () => {
    render(
      <ErrorBoundary>
        <p>All good</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('All good')).toBeInTheDocument();
  });
});

describe('AppShell', () => {
  it('recovers when you move to another page after a crash', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <AppShell route="daily">
        <Boom />
      </AppShell>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      <AppShell route="practice">
        <p>Practice page</p>
      </AppShell>,
    );
    expect(screen.getByText('Practice page')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the navigation working even when the page crashed', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <AppShell route="daily">
        <Boom />
      </AppShell>,
    );
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });

  it('shows the fan-project disclaimer and credits PokéAPI', () => {
    render(
      <AppShell route="daily">
        <p>content</p>
      </AppShell>,
    );
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent(/unofficial fan project/i);
    expect(footer).toHaveTextContent(/not affiliated with Nintendo/i);
    expect(screen.getByRole('link', { name: 'PokéAPI' })).toHaveAttribute(
      'href',
      'https://pokeapi.co/',
    );
    const source = screen.getByRole('link', { name: 'Source on GitHub' });
    expect(source).toHaveAttribute('href', 'https://github.com/noeljj77/SilhouDex');
    expect(source).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('says nothing while online', () => {
    render(
      <AppShell route="daily">
        <p>content</p>
      </AppShell>,
    );
    expect(screen.queryByText(/offline/i)).not.toBeInTheDocument();
  });

  it('tells the player when they go offline, and clears the notice when they are back', () => {
    render(
      <AppShell route="daily">
        <p>content</p>
      </AppShell>,
    );
    act(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('status')).toHaveTextContent(/You’re offline/);
    act(() => {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/offline/i)).not.toBeInTheDocument();
  });
});

describe('reloadStaleBuild', () => {
  const missingFile = () => new Event('vite:preloadError', { cancelable: true });
  const reload = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    reload.mockClear();
    vi.stubGlobal('location', { ...window.location, reload });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reloads once when a page file has gone, then leaves it to the error screen', () => {
    const [first, second] = [missingFile(), missingFile()];
    reloadStaleBuild(first);
    reloadStaleBuild(second);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(first.defaultPrevented).toBe(true);
    expect(second.defaultPrevented).toBe(false);
  });

  it('does not reload offline, where that would lose the page altogether', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    reloadStaleBuild(missingFile());
    expect(reload).not.toHaveBeenCalled();
  });
});
