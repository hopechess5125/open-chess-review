// The engine sometimes gives only the first move or two of its line, mostly Fairy-Stockfish. That is enough
// for a score, but not for showing what the move is about, so such lines are searched further.
import { copy } from './boards.js';
import { finalPosition } from './review.js';
import { uciMove, uciOf } from './tactics.js';

const ENOUGH = 6;   // as many moves as a line shows
const ROUNDS = 4;

/**
 * Returns the results with their best lines made long enough; scores stay as they were.
 * search(jobs, onResult) searches {index, fen} positions and resolves to false when it had to stop early;
 * whatever was finished by then is still used.
 */
export async function completeLines({ played, evals, search }) {
  const lines = evals.map(e => e.lines[0].pv);
  const isShort = i => lines[i].length > 0 && lines[i].length < ENOUGH;
  // When the best move was played, the next position's line simply goes on from there.
  const wasPlayed = i => i < played.moves.length && uciOf(played.moves[i]) === lines[i][0];
  const endOf = i => {
    const chess = copy(played.boards[i]);
    for (const uci of lines[i]) chess.move(uciMove(uci));
    return chess;
  };
  for (let round = 0; round < ROUNDS; round++) {
    const jobs = lines.keys().filter(i => isShort(i) && !wasPlayed(i)).map(index => ({ index, chess: endOf(index) }))
      .filter(({ chess }) => !finalPosition(chess)).map(({ index, chess }) => ({ index, fen: chess.fen() })).toArray();
    if (!jobs.length) break;
    const finished = await search(jobs, (i, { lines: [top] }) => {
      // The reply first: what follows it is the point of the move, and deserves a full search of its own.
      lines[i] = [...lines[i], ...(lines[i].length === 1 ? top.pv.slice(0, 1) : top.pv)];
    });
    if (!finished) break;
  }
  for (let i = lines.length - 2; i >= 0; i--) if (isShort(i) && wasPlayed(i)) lines[i] = [lines[i][0], ...lines[i + 1]];
  return evals.map((e, i) => (lines[i] === e.lines[0].pv ? e : { ...e, lines: [{ ...e.lines[0], pv: lines[i] }, ...e.lines.slice(1)] }));
}
