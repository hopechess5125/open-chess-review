import { siteNames, sitePatterns } from './core/guard.js';
import { describeTab } from './core/tab-status.js';

const button = document.getElementById('allow');
const status = document.getElementById('status');

document.getElementById('sites').textContent = siteNames(chrome, 'or');

async function refresh() {
  button.hidden = await chrome.permissions.contains({ origins: sitePatterns(chrome) });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  status.textContent = await describeTab(chrome, globalThis.OCR_SITES.parseUrl, tab);
}
button.addEventListener('click', () => chrome.permissions.request({ origins: sitePatterns(chrome) }).then(refresh));
refresh().catch(e => { status.textContent = `Could not check this tab: ${e.message}`; });
