import { SITE_PATTERNS } from './core/guard.js';
import { describeTab } from './core/tab-status.js';

const button = document.getElementById('allow');
const status = document.getElementById('status');

async function refresh() {
  button.hidden = await chrome.permissions.contains({ origins: SITE_PATTERNS });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  status.textContent = await describeTab(chrome, globalThis.OCR_SITES.parseUrl, tab);
}
button.addEventListener('click', () => chrome.permissions.request({ origins: SITE_PATTERNS }).then(refresh));
refresh().catch(e => { status.textContent = `Could not check this tab: ${e.message}`; });
