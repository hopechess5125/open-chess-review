// Creates dist/chrome and dist/firefox. The code is identical; only the manifest differs.
// With --lichess-only: dist/lichess-only/chrome and /firefox, which have no access to Chess.com at all.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkEngines } from './check-engines.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const lichessOnly = process.argv.includes('--lichess-only');
const matches = ['https://lichess.org/*', ...(lichessOnly ? [] : ['https://www.chess.com/*'])];
const icons = { 16: 'icons/16.png', 48: 'icons/48.png', 128: 'icons/128.png' };

const base = {
  manifest_version: 3,
  name: 'Open Chess Review',
  version,
  description: `Free, unlimited game reviews with explanations for finished Lichess ${lichessOnly ? '' : 'and Chess.com '}games. No annoying AI or server to steal data.`,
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
      gecko: { id: '@openchessreview', strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } },
    },
  },
};

checkEngines();
for (const [name, manifest] of Object.entries(targets)) {
  const folder = `dist/${lichessOnly ? 'lichess-only/' : ''}${name}`;
  const out = `${root}${folder}`;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(`${root}src`, out, { recursive: true });
  cpSync(`${root}LICENSE`, `${out}/LICENSE`);
  cpSync(`${root}LICENSES`, `${out}/LICENSES`, { recursive: true });
  // As .txt, because browsers download .md files instead of showing them.
  cpSync(`${root}THIRD-PARTY-NOTICES.md`, `${out}/licenses.txt`);
  cpSync(`${root}PRIVACY.md`, `${out}/privacy.txt`);
  writeFileSync(`${out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(folder);
}
