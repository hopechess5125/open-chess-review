// Fair-play guard: decides whether the engine may run at all.
// Anything other than a clear "no live game anywhere" blocks it.
export const SITE_PATTERNS = ['https://lichess.org/*', 'https://www.chess.com/*'];
const SAFE_STATES = new Set(['none', 'finished', 'unsupported']);

export const withTimeout = (promise, ms) =>
  Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

/** Returns a list of reasons not to run; an empty list means it is safe. */
export async function findBlockers(api, parseUrl, timeoutMs = 12000) {
  if (!(await api.permissions.contains({ origins: SITE_PATTERNS }))) return [{ kind: 'permission' }];
  const tabs = await api.tabs.query({ url: SITE_PATTERNS });
  const checks = tabs.map(async tab => {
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
  });
  return (await Promise.all(checks)).filter(Boolean);
}
