// Compares the bundled engines with engines/SHA256SUMS. Also runs before every build.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const FOLDERS = ['src/vendor/stockfish', 'src/vendor/fairy-stockfish'];

/** Throws when an engine file is changed, missing or not listed. */
export function checkEngines() {
  const listed = readFileSync(`${root}engines/SHA256SUMS`, 'utf8').trim().split('\n').map(line => line.split(/\s+/));
  for (const [hash, file] of listed) {
    const actual = createHash('sha256').update(readFileSync(root + file)).digest('hex');
    if (actual !== hash) throw new Error(`${file} does not match engines/SHA256SUMS`);
  }
  const known = new Set(listed.map(([, file]) => file));
  const extra = FOLDERS.flatMap(folder => readdirSync(root + folder).map(name => `${folder}/${name}`))
    .filter(file => !file.endsWith('package.json') && !known.has(file));
  if (extra.length) throw new Error(`Not listed in engines/SHA256SUMS: ${extra.join(', ')}`);
  return listed.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`${checkEngines()} engine files match engines/SHA256SUMS`);
