// Combines moves and engine results into a finished review.
import { Chess } from '../vendor/chess.js';
import { LABELS, classify, sacrificed } from './classify.js';
import { WEAK, explain, weaknesses } from './explain.js';
import { gameAccuracy, negate, winPercent } from './score.js';
import { uciMove } from './tactics.js';
import { phaseAccuracy } from './phases.js';

export const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');

/** Replays a game; throws if any move is illegal. */
export function replay(game) {
  const chess = game.startFen ? new Chess(game.startFen) : new Chess();
  const fens = [chess.fen()];
  const moves = game.moves.map(text => {
    const m = chess.move(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text) ? uciMove(text) : text);
    fens.push(chess.fen());
    return m;
  });
  return { fens, moves };
}

/** Result for positions where the game is already over; null when the engine is needed. */
export function finalPosition(fen) {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { lines: [{ mate: 0, pv: [] }] };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { lines: [{ cp: 0, pv: [] }] };
  return null;
}

const scoreOf = line => (line.mate !== undefined ? { mate: line.mate } : { cp: line.cp });

/** evals[i] = engine result for fens[i], scored for the side to move there. */
export function buildReview({ fens, moves }, evals, openings) {
  const white = i => {
    const s = scoreOf(evals[i].lines[0]);
    return fens[i].split(' ')[1] === 'w' ? s : negate(s);
  };
  const reviewed = [];
  let inBook = true;
  let opening = null;

  moves.forEach((move, i) => {
    const [top, second] = evals[i].lines;
    const next = evals[i + 1].lines[0];
    const before = new Chess(fens[i]);
    const after = new Chess(fens[i + 1]);
    const uci = move.from + move.to + (move.promotion || '');
    const bestUci = top.pv[0];
    const isBest = uci === bestUci || after.isCheckmate();
    const bestScore = scoreOf(top);
    const score = negate(scoreOf(next));
    const winBefore = winPercent(bestScore);
    const winAfter = winPercent(score);
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);

    const name = openings[positionKey(fens[i + 1])];
    inBook = inBook && name !== undefined;
    if (inBook && name) opening = name;

    const chess = new Chess(fens[i]);
    const bestLineSan = [];
    const bestLineFens = [];
    for (const u of top.pv.slice(0, 10)) {
      try { bestLineSan.push(chess.move(uciMove(u)).san); } catch { break; }
      bestLineFens.push(chess.fen());
    }
    const reply = next.pv[0] ? new Chess(fens[i + 1]).move(uciMove(next.pv[0])) : null;

    const m = {
      ply: i + 1, move, uci, before, after, fenBefore: fens[i], fenAfter: fens[i + 1],
      bestUci, bestSan: bestLineSan[0], bestLine: top.pv, bestLineSan, bestLineFens, bestScore,
      score, whiteBefore: white(i), whiteAfter: white(i + 1), winBefore, winAfter, loss,
      secondWin: second ? winPercent(scoreOf(second)) : null,
      isBest, inBook, opening, legalMoves: before.moves().length,
      afterLine: next.pv, reply, previous: moves[i - 1] || null,
      opponentLoss: reviewed[i - 1]?.loss ?? 0,
    };
    m.label = classify(m);
    m.sacrifice = m.label === 'brilliant' ? sacrificed(before, after, move) : null;
    m.flaw = WEAK.has(m.label) ? weaknesses(m) : null;
    m.text = explain(m);
    reviewed.push(m);
  });

  const counts = { w: {}, b: {} };
  for (const side of ['w', 'b']) for (const l of Object.keys(LABELS)) counts[side][l] = 0;
  for (const m of reviewed) counts[m.move.color][m.label]++;

  const whiteWins = fens.map((_, i) => winPercent(white(i)));
  const firstMover = fens[0].split(' ')[1];
  return {
    phases: phaseAccuracy(fens, whiteWins),
    /** Accuracy of both sides counting only the first `ply` moves. */
    accuracyAt: ply => (ply > 0 ? gameAccuracy(whiteWins.slice(0, ply + 1), firstMover) : { w: null, b: null }),
    moves: reviewed, counts, opening, whiteWins,
    whiteScores: fens.map((_, i) => white(i)),
    accuracy: gameAccuracy(whiteWins, firstMover),
  };
}
