// Trying out moves on the board of a reviewed game. A step is one move of such a line: {uci, san, fen, from, to}.
import { copy } from './boards.js';
import { finalPosition, buildReview } from './review.js';
import { uciMove, uciOf } from './tactics.js';

/** Where the piece is put down. In Chess960 the king castles by going onto its own rook. */
const targetOf = m => uciOf(m).slice(2, 4);
const boardMoves = chess => (finalPosition(chess) ? [] : chess.moves({ verbose: true }).filter(m => !m.drop));

/** Legal moves of the pieces on the board: Map of square -> squares. */
export function destinations(chess) {
  const squares = new Map();
  for (const m of boardMoves(chess)) squares.set(m.from, [...new Set([...(squares.get(m.from) ?? []), targetOf(m)])]);
  return squares;
}

/** The moves between two squares: none, one, or one per piece that a pawn can become, the queen first. */
export const movesBetween = (chess, from, to) => boardMoves(chess).filter(m => m.from === from && targetOf(m) === to).map(uciOf)
  .sort((a, b) => 'qrbnk'.indexOf(a[4]) - 'qrbnk'.indexOf(b[4]));

/** Crazyhouse: the squares where a piece in hand can be dropped. */
export const dropSquares = (chess, type) => (finalPosition(chess) ? []
  : chess.moves({ verbose: true }).filter(m => m.drop && m.piece === type).map(m => m.to));

export function stepOf(chess, uci) {
  const after = copy(chess);
  const m = after.move(uciMove(uci));
  return { uci, san: m.san, fen: after.fen(), from: m.from, to: m.to };
}

/** The game up to `ply`, followed by the steps, in the form of replay(). */
export function pathOf(played, ply, steps) {
  const boards = played.boards.slice(0, ply + 1);
  const moves = played.moves.slice(0, ply);
  for (const { uci } of steps) {
    const chess = copy(boards.at(-1));
    moves.push(chess.move(uciMove(uci)));
    boards.push(chess);
  }
  return { boards, fens: boards.map(b => b.fen()), moves };
}

/**
 * Reviews the last step like a move of the game. evals = the engine's results for the game's positions,
 * resultOf(fen) = for any other one. Null when a result is still missing.
 */
export function judgeLast({ played, evals, openings, ply, steps, resultOf }) {
  const path = pathOf(played, ply, steps);
  const results = path.boards.map((chess, i) => (i <= ply ? evals[i] : finalPosition(chess) ?? resultOf(path.fens[i])));
  return results.every(Boolean) ? buildReview(path, results, openings, { explainFrom: path.moves.length - 1 }).moves.at(-1) : null;
}
