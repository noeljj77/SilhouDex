import { useEffect, useState } from 'react';
import { msUntilNextUtcDay, toDateKey } from '../../lib/utcDate.ts';

/** Timers stand still while a computer sleeps, so one long wait for midnight could end hours late. */
const LONGEST_WAIT_MS = 30_000;

/**
 * The current time, refreshed just after each UTC midnight. Anything that depends on "today"
 * (the daily challenge, streaks, the calendar) re-renders on its own when the date changes,
 * including when the tab or the computer wakes up on another day.
 */
export function useUtcClock(): Date {
  const [now, setNow] = useState(() => new Date());
  const dateKey = toDateKey(now);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const current = new Date();
      if (toDateKey(current) !== dateKey) setNow(current);
      else timer = setTimeout(check, Math.min(msUntilNextUtcDay(current) + 250, LONGEST_WAIT_MS));
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [dateKey]);

  return now;
}
