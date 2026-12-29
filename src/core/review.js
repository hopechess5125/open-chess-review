// Combines moves and engine results into a finished review.
import { copy, lostBy, wonBy } from './boards.js';
import { variantOf } from './variants.js';
import { LABELS, classify, sacrificed } from './classify.js';
import { WEAK, explain, weaknesses } from './explain.js';
import { gameAccuracy, negate, winPercent } from './score.js';
import { shownLine, uciMove, uciOf } from './tactics.js';
import { phaseAccuracy } from './phases.js';

export const positionKey = fen => fen.split(' ').slice(0, 4).join(' ');

/** Replays a game; throws if any move is illegal. */
export function replay(game) {
  const { Board } = variantOf(game);
  const chess = game.startFen ? new Board(game.startFen) : new Board();
  const boards = [copy(chess)];
  const moves = game.moves.map(text => {
    const m = chess.move(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text) ? uciMove(text) : text);
    boards.push(copy(chess));
    return m;
  });
  return { boards, fens: boards.map(b => b.fen()), moves };
}

/** Result for positions where the game is already over; null when the engine is needed. */
export function finalPosition(chess) {
  if (wonBy(chess)) return { lines: [{ mate: 0, pv: [] }] };
  if (lostBy(chess)) return { lines: [{ mate: 1, pv: [] }] };
  if (chess.variantDraw?.() || chess.isStalemate() || chess.isInsufficientMaterial()) return { lines: [{ cp: 0, pv: [] }] };
  return null;
}

// The end of an engine line has hardly been searched, so only the start is shown, unless the win is forced.
const shownMoves = score => (score.mate !== undefined ? 10 : 6);

const scoreOf = line => (line.mate !== undefined ? { mate: line.mate } : { cp: line.cp });

/**
 * evals[i] = engine result for boards[i], scored for the side to move there.
 * Moves before explainFrom only get a label, because the explanations take most of the time.
 */
export function buildReview({ boards, fens, moves }, evals, openings, { explainFrom = 0 } = {}) {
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
    const [before, after] = [boards[i], boards[i + 1]];
    const uci = uciOf(move);
    const bestUci = top.pv[0];
    const isBest = uci === bestUci || wonBy(after);
    const bestScore = scoreOf(top);
    const score = negate(scoreOf(next));
    const winBefore = winPercent(bestScore);
    const winAfter = winPercent(score);
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);

    const name = openings[positionKey(fens[i + 1])];
    inBook = inBook && name !== undefined;
    if (inBook && name) opening = name;

    const reply = next.pv[0] ? copy(after).move(uciMove(next.pv[0])) : null;

    const m = {
      ply: i + 1, move, uci, before, after,
      bestUci, bestLine: top.pv, bestShown: shownLine(before, top.pv, shownMoves(bestScore)), bestScore,
      score, whiteBefore: white(i), whiteAfter: white(i + 1), winBefore, winAfter, loss,
      secondWin: second ? winPercent(scoreOf(second)) : null,
      isBest, inBook, opening, legalMoves: before.moves().length,
      afterLine: next.pv, reply, previous: moves[i - 1] || null,
      opponentLoss: reviewed[i - 1]?.loss ?? 0,
    };
    m.bestSan = m.bestShown[0]?.san;
    m.label = classify(m);
    reviewed.push(m);
    if (i < explainFrom) return;
    m.sacrifice = m.label === 'brilliant' ? sacrificed(before, after, move, score) : null;
    m.flaw = WEAK.has(m.label) ? weaknesses(m) : null;
    m.afterShown = WEAK.has(m.label) ? shownLine(after, m.afterLine, shownMoves(score)) : [];
    m.text = explain(m);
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
