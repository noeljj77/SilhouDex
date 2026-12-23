import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressProvider } from '../app/ProgressProvider.tsx';
import { CloudProvider } from './CloudProvider.tsx';
import type { CloudController } from './syncController.ts';

const NOW = new Date('2026-11-02T10:00:00.000Z');
let visibility: DocumentVisibilityState = 'visible';

function setup() {
  const stop = vi.fn();
  const controller = {
    getState: vi.fn(),
    subscribe: () => () => {},
    signIn: vi.fn(),
    signOut: vi.fn(),
    refresh: vi.fn(),
    flush: vi.fn(),
    start: vi.fn(() => stop),
  } satisfies CloudController;
  const view = render(
    <StrictMode>
      <ProgressProvider>
        <CloudProvider controller={controller}>x</CloudProvider>
      </ProgressProvider>
    </StrictMode>,
  );
  return { controller, stop, view };
}

const show = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
  visibility = 'visible';
  vi.useRealTimers();
});

describe('CloudProvider', () => {
  it('leaves exactly one sync running in development, where React starts everything twice', () => {
    const { controller, stop, view } = setup();
    expect(controller.start.mock.calls.length - stop.mock.calls.length).toBe(1);
    view.unmount();
    expect(controller.start.mock.calls.length).toBe(stop.mock.calls.length);
  });

  it('saves when the page is left, and looks for news after a longer absence', () => {
    const { controller } = setup();
    show('hidden');
    expect(controller.flush).toHaveBeenCalledTimes(1);
    show('visible');
    expect(controller.refresh).not.toHaveBeenCalled();

    show('hidden');
    vi.setSystemTime(NOW.getTime() + 61_000);
    show('visible');
    expect(controller.refresh).toHaveBeenCalledTimes(1);
  });

  it('tries again when the connection returns', () => {
    const { controller, view } = setup();
    window.dispatchEvent(new Event('online'));
    expect(controller.refresh).toHaveBeenCalledTimes(1);
    view.unmount();
    window.dispatchEvent(new Event('online'));
    expect(controller.refresh).toHaveBeenCalledTimes(1);
  });
});
