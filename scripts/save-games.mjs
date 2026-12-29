// Fills in test/fixtures/famous-games.json. Run it after adding a game (only "moves" is needed) or after changing
// the rules on purpose, and read the difference before you commit it.
//   moves - the game
//   evals - per position, Stockfish's two best lines at Standard depth: [score, first moves], '#3' is a checkmate
//   marks - our labels for the moves that stand out
import { readFileSync, writeFileSync } from 'node:fs';
import { analyse, marksOf, reviewSaved } from '../test/helpers.js';
import { replay } from '../src/core/review.js';

const DEPTH = 18;
const LINE = 12;   // moves kept of each line
const file = new URL('../test/fixtures/famous-games.json', import.meta.url);
const games = JSON.parse(readFileSync(file, 'utf8'));

for (const [name, game] of Object.entries(games)) {
  game.evals ??= (await analyse({ moves: game.moves.split(' ') }, DEPTH)).map(({ lines }) =>
    lines.map(l => [l.mate === undefined ? l.cp : `#${l.mate}`, l.pv.slice(0, LINE).join(' ')]));
  game.marks = marksOf(reviewSaved(game));
  console.log(`${name}: ${replay({ moves: game.moves.split(' ') }).moves.length} moves\n  ${game.marks.join('\n  ')}`);
}
const body = Object.entries(games).map(([name, { moves, marks, evals }]) =>
  `${JSON.stringify(name)}: {\n"moves": ${JSON.stringify(moves)},\n"marks": ${JSON.stringify(marks)},\n"evals": [\n${evals.map(e => JSON.stringify(e)).join(',\n')}\n]}`);
writeFileSync(file, `{\n${body.join(',\n')}\n}\n`);
