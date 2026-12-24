// Makes src/data/atomic-openings.json: the opening positions strong Atomic players reach often.
// Input: a month of rated Atomic games from https://database.lichess.org (CC0), unpacked, on stdin.
//   zstdcat lichess_db_atomic_rated_2026-11.pgn.zst | node scripts/atomic-book.mjs
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Atomic } from '../src/core/boards.js';
import { positionKey } from '../src/core/review.js';
import { winPercent } from '../src/core/score.js';

const STRONG = 1900;        // both players at least this rating
const PLIES = 12;
const SHARE = 0.005;        // of all strong games
const MOVE_SHARE = 0.05;    // of the games that reached the position before
const MOST_LOST = 10;       // winning chances: a popular Mistake is not a book move

const seen = new Map([['', { count: 0 }]]);   // line of moves -> {count, score, key}
let ratings = [];
for await (const line of createInterface({ input: process.stdin })) {
  if (line.startsWith('[Event ')) ratings = [];
  const elo = line.match(/^\[(?:White|Black)Elo "(\d+)"/);
  if (elo) ratings.push(+elo[1]);
  if (!line.startsWith('1. ')) continue;
  const strong = ratings.length === 2 && Math.min(...ratings) >= STRONG;
  if (strong) seen.get('').count++;
  let path = '';
  const moves = line.matchAll(/(?<= )([KQRBNOa-h][\w=+#-]*)[?!]*(?= )(?: \{ \[%eval ([^\]]+)\])?/g);
  for (const [, san, score] of [...moves].slice(0, PLIES)) {
    path += ` ${san}`;
    if (!seen.has(path)) seen.set(path, { count: 0 });
    const entry = seen.get(path);
    if (strong) entry.count++;
    if (score) entry.score ??= score.startsWith('#') ? { mate: +score.slice(1) } : { cp: score * 100 };
  }
}

const total = seen.get('').count;
const book = {};
const known = new Set(['']);
// Shorter lines come first, so a line is only in the book when the one before it is.
for (const [path, { count, score }] of [...seen].sort((a, b) => a[0].split(' ').length - b[0].split(' ').length)) {
  const parent = path.slice(0, path.lastIndexOf(' '));
  if (!path || !known.has(parent) || !score) continue;
  const old = seen.get(parent);
  if (count < total * SHARE || count < old.count * MOVE_SHARE) continue;
  const change = old.score ? winPercent(score) - winPercent(old.score) : 0;
  const white = path.split(' ').length % 2 === 0;
  if ((white ? -change : change) > MOST_LOST) continue;
  known.add(path);
  const chess = new Atomic();
  for (const san of path.trim().split(' ')) chess.move(san);
  book[positionKey(chess.fen())] = '';
}
writeFileSync(fileURLToPath(new URL('../src/data/atomic-openings.json', import.meta.url)), `${JSON.stringify(book).replaceAll(',"', ',\n"')}\n`);
console.log(`${total} strong games, ${Object.keys(book).length} positions`);
if (process.argv.includes('--show')) console.log([...known].join('\n'));
