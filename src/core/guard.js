// Fair-play guard: decides whether the engine may run at all.
// Anything other than a clear "no live game anywhere" blocks it.
/** The sites this build of the extension supports, as listed in its manifest. */
export const sitePatterns = api => api.runtime.getManifest().host_permissions;
/** "lichess.org and chess.com" */
export const siteNames = (api, word = 'and') =>
  sitePatterns(api).map(p => new URL(p.replace('*', '')).hostname.replace('www.', '')).join(` ${word} `);

const SAFE_STATES = new Set(['none', 'finished', 'unsupported']);

export const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

/**
 * Returns a list of reasons not to run; an empty list means it is safe.
 * `onBlocker` hears each reason as soon as it is known, without waiting for slower tabs.
 */
export async function findBlockers(api, parseUrl, onBlocker = () => {}, timeoutMs = 1500) {
  const sites = sitePatterns(api);
  if (!(await api.permissions.contains({ origins: sites }))) return [{ kind: 'permission' }];
  const tabs = await api.tabs.query({ url: sites });
  const check = async tab => {
    const refs = [tab.url, tab.pendingUrl].filter(Boolean).map(parseUrl).filter(Boolean);
    if (!refs.length) return null;
    if (refs.some(r => r.playing)) return { kind: 'live', tabId: tab.id, title: tab.title };
    try {
      const answer = await withTimeout(api.tabs.sendMessage(tab.id, { type: 'gameState' }), timeoutMs);
      if (SAFE_STATES.has(answer?.state)) return null;
      return { kind: answer?.state === 'live' ? 'live' : 'unclear', tabId: tab.id, title: tab.title };
    } catch {
      return { kind: 'unclear', tabId: tab.id, title: tab.title };
    }
  };
  const found = await Promise.all(tabs.map(async tab => {
    const blocker = await check(tab);
    if (blocker) onBlocker(blocker);
    return blocker;
  }));
  return found.filter(Boolean);
}

/**
 * Makes the function that runs one check. Checks can overlap: a reason to stop counts at once, also from
 * an older check, but only the newest check can say that it is safe.
 *   find(onBlocker)  - like findBlockers
 *   onFound(blocker) - one reason is known, others may follow
 *   onBlocked(list)  - all reasons of a check
 *   onSafe()
 */
export function createGuard({ find, onFound, onBlocked, onSafe }) {
  let newest = 0;
  let settled = 0;   // the newest check that finished; older ones no longer count
  return async function guard() {
    const turn = ++newest;
    let blockers;
    try {
      blockers = await find(blocker => { if (turn > settled) onFound(blocker); });
    } catch { blockers = [{ kind: 'unclear' }]; }
    if (turn < settled) return;
    if (blockers.length) {
      settled = turn;
      onBlocked(blockers);
    } else if (turn === newest) {
      settled = turn;
      onSafe();
    }
  };
}
