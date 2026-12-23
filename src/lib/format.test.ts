import { describe, expect, it } from 'vitest';
import { formatCountdown, formatLongDate } from './format.ts';

describe('formatCountdown', () => {
  it.each([
    [0, '00:00:00'],
    [1, '00:00:01'],
    [999, '00:00:01'],
    [1000, '00:00:01'],
    [61_000, '00:01:01'],
    [3_725_000, '01:02:05'],
    [86_399_000, '23:59:59'],
    [86_400_000, '24:00:00'],
    [-500, '00:00:00'],
  ])('formats %i ms as %s', (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});

describe('formatLongDate', () => {
  it('gives the UTC date in words, whatever the time zone', () => {
    expect(formatLongDate('2026-11-05T23:59:00.000Z')).toBe('5 November 2026');
  });

  it('is null for something that is not a date', () => {
    expect(formatLongDate('nonsense')).toBeNull();
  });
});
