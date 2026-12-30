// Runs on lichess.org and chess.com. Adds one Review button to finished games (and nothing at all to any other page) and
// tells the review page whether this tab holds a live game. Never touches the board.
(() => {
  const { parseUrl, fetchGame, readVariantPage, boardSide, showsResult } = globalThis.OCR_SITES;
  const RECHECK_MS = 15000;
  const RESULT_RECHECK_MS = 3000;   // while the page shows a result that the site's data does not confirm yet
  const REUSE_MS = 8000;

  let key = null;      // which game this tab is on
  let result = null;   // last known {state, game}
  let checkedAt = 0;
  let pending = null;
  let host = null;

  const keyOf = ref => (ref ? `${ref.site}:${ref.id || 'play'}` : null);

  async function status() {
    const ref = parseUrl(location.href);
    const now = keyOf(ref);
    if (now !== key) { key = now; result = null; checkedAt = 0; pending = null; }
    if (!ref) return { state: 'none' };
    if (ref.playing) return { state: 'live' };
    if (ref.variantPage) {
      if (!result?.game) result = readVariantPage(ref, document);
      return result;
    }
    // A finished game stays finished; anything else has to be asked again.
    if (result && (result.state === 'finished' || Date.now() - checkedAt < REUSE_MS)) return result;
    if (!pending) {
      const mine = fetchGame(ref).then(r => {
        if (pending === mine) { result = r; checkedAt = Date.now(); pending = null; }
        return r;
      });
      pending = mine;
    }
    const answer = await pending;
    return keyOf(parseUrl(location.href)) === now ? answer : status();
  }

  function hideButton() { host?.remove(); host = null; }

  function showButton(variantPage) {
    if (host?.isConnected) return;
    host = document.createElement('div');
    // Chess.com has its own move buttons in the bottom-right corner; its side menu is empty here.
    const spot = location.hostname === 'www.chess.com' && innerWidth >= 1100 ? 'left:20px;bottom:190px' : 'right:20px;bottom:20px';
    host.style.cssText = `position:fixed;${spot};z-index:2147483000`;
    const root = host.attachShadow({ mode: 'closed' });
    const button = document.createElement('button');
    button.textContent = variantPage ? '♞ Start review' : '♞ Review game';
    button.style.cssText = 'font:600 15px system-ui,sans-serif;color:#fff;background:#3b6fd4;border:0;'
      + 'border-radius:10px;padding:12px 18px;cursor:pointer;box-shadow:0 3px 12px rgba(0,0,0,.4)';
    button.addEventListener('click', async () => {
      const current = await status();
      if (!current.game) {
        if (variantPage) {
          button.textContent = current.reason
            || (current.state === 'finished' ? 'Open the PGN tab, then click again' : 'This game is not over yet');
        }
        return;
      }
      const ref = parseUrl(location.href);
      try {
        await chrome.runtime.sendMessage({
          type: 'openReview',
          game: { ...current.game, orientation: ref?.orientation || boardSide(ref, document) || current.game.orientation },
        });
      } catch {
        button.textContent = 'Reload this page, then try again';
      }
    });
    root.append(button);
    document.body.append(host);
  }

  let lastHref = null;
  let lastTick = 0;
  async function tick() {
    const urlChanged = location.href !== lastHref;
    const over = result?.state === 'live' && showsResult(parseUrl(location.href), document);
    const due = !document.hidden && result?.state !== 'finished' && Date.now() - lastTick > (over ? RESULT_RECHECK_MS : RECHECK_MS);
    if (!urlChanged && !due) return;
    checkedAt = 0;   // time to ask again, not to repeat the last answer
    if (urlChanged) hideButton();
    lastHref = location.href;
    lastTick = Date.now();
    const s = await status();
    if (location.href !== lastHref) return;
    hideButton();
    // On a variants page the button also says why a game cannot be reviewed.
    const variantPage = Boolean(parseUrl(location.href)?.variantPage);
    if (s.state === 'finished' || (variantPage && s.state === 'unsupported')) showButton(variantPage);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type !== 'gameState') return undefined;
    status().then(s => reply({ state: s.state, reason: s.reason }), () => reply({ state: 'unknown' }));
    return true;
  });

  setInterval(tick, 1000);
  tick();
})();
