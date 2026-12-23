const KEY = 'silhoudex:v1:reloaded-at';
/** Never reload twice in this time, so a file that is really gone cannot cause an endless loop. */
const PAUSE_MS = 60_000;

/**
 * Publishing a new version removes the old version's files, so a tab opened before it can no longer
 * load the pages it has not visited yet. Reloading fetches the new version; progress is saved after
 * every guess, so nothing is lost. If that does not help, the normal error screen shows.
 */
export function reloadStaleBuild(event: Event) {
  if (!navigator.onLine) return;
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < PAUSE_MS) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return; // without a memory of the last reload it is safer not to
  }
  event.preventDefault();
  window.location.reload();
}
