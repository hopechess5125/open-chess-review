// Creates dist/chrome and dist/firefox. The code is identical; only the manifest differs.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkEngines } from './check-engines.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const matches = ['https://lichess.org/*', 'https://www.chess.com/*'];
const icons = { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' };

const base = {
  manifest_version: 3,
  name: 'Open Chess Review',
  version,
  description: 'Free, unlimited game reviews with explanations for finished Lichess and Chess.com games. No AI, no server.',
  icons,
  action: { default_popup: 'popup.html', default_icon: icons },
  permissions: ['storage'],
  host_permissions: matches,
  content_scripts: [{ matches, js: ['sites.js', 'content.js'], run_at: 'document_idle' }],
  content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
};
const targets = {
  chrome: { ...base, minimum_chrome_version: '125', background: { service_worker: 'background.js' } },
  firefox: {
    ...base,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: { id: 'open-chess-review@local', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
    },
  },
};

checkEngines();
for (const [name, manifest] of Object.entries(targets)) {
  const out = `${root}dist/${name}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(`${root}src`, out, { recursive: true });
  cpSync(`${root}LICENSE`, `${out}/LICENSE`);
  writeFileSync(`${out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`dist/${name}`);
}
