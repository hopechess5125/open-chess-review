// Builds src/data/openings.json from the lichess-org/chess-openings TSV files (CC0).
// Usage: node scripts/build-openings.mjs <folder with a.tsv ... e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from '../src/vendor/chess.js';
import { positionKey } from '../src/core/review.js';

const book = {};
for (const f of 'abcde') {
  for (const row of readFileSync(join(process.argv[2], `${f}.tsv`), 'utf8').split('\n').slice(1)) {
    const [, name, pgn] = row.split('\t');
    if (!pgn) continue;
    const chess = new Chess();
    for (const san of pgn.trim().split(/\s+/).filter(t => !/^\d+\./.test(t))) {
      chess.move(san);
      book[positionKey(chess.fen())] ??= '';   // on the way to a named opening
    }
    book[positionKey(chess.fen())] = name;
  }
}
writeFileSync(new URL('../src/data/openings.json', import.meta.url), JSON.stringify(book));
console.log(Object.keys(book).length, 'positions');
