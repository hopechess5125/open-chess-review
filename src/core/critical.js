// The moves that decide a game get a second, deeper search. Fairly quick, and most of what it buys is here.
import { buildReview } from './review.js';

const TELLING = new Set(['brilliant', 'great', 'miss']);
const COSTLY_LOSS = 4;   // percent of winning chances
const ROUNDS = 2;        // a deeper look at one move can make its neighbor critical

const isCritical = m => m.label !== 'book' && (m.loss >= COSTLY_LOSS || TELLING.has(m.label));
const weight = m => (TELLING.has(m.label) ? 100 : 0) + m.loss;

/** Indexes of the positions before and after every critical move, the most telling moves first. */
export function criticalPositions(moves) {
  const critical = moves.filter(isCritical).sort((a, b) => weight(b) - weight(a));
  return [...new Set(critical.flatMap(m => [m.ply - 1, m.ply]))];
}

/** Results with an empty line are positions where the game is over: nothing deeper to find. */
const isExact = result => !result.lines[0].pv.length;

/**
 * Uses the deeper results, but only where a move has them on both sides: comparing a deep score with a
 * shallow one would invent mistakes. deeper = Map of position index -> engine result.
 */
export function mergeDeeper(evals, deeper) {
  const merged = [...evals];
  const deep = i => deeper.get(i) ?? (isExact(evals[i]) ? evals[i] : null);
  for (let i = 0; i + 1 < evals.length; i++) {
    if (deep(i) && deep(i + 1)) [merged[i], merged[i + 1]] = [deep(i), deep(i + 1)];
  }
  return merged;
}

/**
 * Searches the critical positions again and returns the improved results.
 * search(jobs) puts its results into `deeper` and resolves to false when it had to stop early;
 * whatever was finished by then is still used.
 */
export async function deepen({ played, evals, openings, deeper, search }) {
  let best = mergeDeeper(evals, deeper);
  for (let round = 0; round < ROUNDS; round++) {
    const { moves } = buildReview(played, best, openings, { explainFrom: Infinity });
    const jobs = criticalPositions(moves).filter(i => !deeper.has(i) && !isExact(evals[i]))
      .map(index => ({ index, fen: played.fens[index] }));
    if (!jobs.length) break;
    const finished = await search(jobs);
    best = mergeDeeper(evals, deeper);
    if (!finished) break;
  }
  return best;
}
