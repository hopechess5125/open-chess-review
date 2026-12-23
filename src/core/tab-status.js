// One plain sentence about a tab, for the popup.
import { SITE_PATTERNS, withTimeout } from './guard.js';

export async function describeTab(api, parseUrl, tab, timeoutMs = 12000) {
  if (!(await api.permissions.contains({ origins: SITE_PATTERNS }))) {
    return 'No access to the chess sites yet. Click "Allow access to both sites", then reload the game page.';
  }
  const ref = tab?.url && parseUrl(tab.url);
  if (!ref) return 'This tab is not a game page.';
  if (ref.playing) return 'This is the play page. Reviews stay off while it is open.';
  let answer;
  try {
    answer = await withTimeout(api.tabs.sendMessage(tab.id, { type: 'gameState' }), timeoutMs);
  } catch {
    return 'The extension is not running on this page yet. Reload this page (F5).';
  }
  switch (answer?.state) {
    case 'finished': return 'Finished game found. Click "Review game" in the bottom-right corner of the page.';
    case 'live': return 'This game is still in progress. Reviews stay off until it is over.';
    case 'unsupported': return `This game cannot be reviewed: ${answer.reason}.`;
    case 'none': return 'The site has no game at this address.';
    default: return `Could not confirm that this game is over: ${answer?.reason || 'the site gave no clear answer'}.`;
  }
}
