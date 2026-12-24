// Splits a game into opening, middlegame and endgame the way Lichess does.
import { Chess } from '../vendor/chess.js';
import { gameAccuracy } from './score.js';

const count = (squares, test) => squares.filter(p => p && test(p)).length;

/** How entangled the armies are in one 2x2 area; y = its lower rank, 1-7. */
function regionScore(y, white, black) {
  switch (`${white}${black}`) {
    case '10': return 1 + (8 - y);
    case '20': return y > 2 ? 2 + (y - 2) : 0;
    case '30': case '40': return y > 1 ? 3 + (y - 1) : 0;
    case '01': return 1 + y;
    case '11': return 5 + Math.abs(4 - y);
    case '21': return 4 + (y - 1);
    case '31': return 5 + (y - 1);
    case '02': return y < 6 ? 2 + (6 - y) : 0;
    case '12': return 4 + (7 - y);
    case '22': return 7;
    case '03': case '04': return y < 7 ? 3 + (7 - y) : 0;
    case '13': return 5 + (7 - y);
    default: return 0;
  }
}

function describe(fen) {
  // Only the pieces matter here, whatever the variant. rows[0] is rank 8.
  const rows = new Chess(`${fen.split(' ')[0].replace(/\[.*\]|~/g, '')} w - - 0 1`, { skipValidation: true }).board();
  const officers = count(rows.flat(), p => p.type !== 'p' && p.type !== 'k');
  let mixed = 0;
  for (let y = 1; y <= 7; y++) {
    for (let x = 0; x < 7; x++) {
      const area = [rows[8 - y][x], rows[8 - y][x + 1], rows[7 - y][x], rows[7 - y][x + 1]];
      mixed += regionScore(y, count(area, p => p.color === 'w'), count(area, p => p.color === 'b'));
    }
  }
  const sparse = count(rows[7], p => p.color === 'w') < 4 || count(rows[0], p => p.color === 'b') < 4;
  return { officers, middlegame: officers <= 10 || sparse || mixed > 150 };
}

/** Position numbers where the middlegame and the endgame begin; null when never reached. */
export function divide(fens) {
  const facts = fens.map(describe);
  const first = test => { const i = facts.findIndex(test); return i < 0 ? null : i; };
  const middle = first(f => f.middlegame);
  const end = middle === null ? null : first(f => f.officers <= 6);
  return { middle: end !== null && middle >= end ? null : middle, end };
}

/** Accuracy of both sides per phase: [{name, from, to, accuracy: {w, b} | null}]. */
export function phaseAccuracy(fens, whiteWins) {
  const { middle, end } = divide(fens);
  const last = fens.length - 1;
  const openingEnd = middle ?? end ?? last;
  const spans = [
    ['Opening', 0, openingEnd],
    ['Middlegame', middle, middle === null ? null : end ?? last],
    ['Endgame', end, end === null ? null : last],
  ];
  return spans.map(([name, from, to]) => ({
    name, from, to,
    accuracy: from !== null && to > from
      ? gameAccuracy(whiteWins.slice(from, to + 1), fens[from].split(' ')[1]) : null,
  }));
}
