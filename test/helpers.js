import { readFileSync } from 'node:fs';
import '../src/sites.js';
import { analysePositions } from '../src/core/engine.js';
import { buildReview, finalPosition, replay } from '../src/core/review.js';
import { completeLines } from '../src/core/lines.js';
import { variantOf } from '../src/core/variants.js';
import { createWorker } from './node-worker.js';

export const sites = globalThis.OCR_SITES;
export const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
export const openings = JSON.parse(read('../src/data/openings.json'));
/** Famous games with saved engine results, by name; made by scripts/save-games.mjs. */
export const famous = JSON.parse(read('./fixtures/famous-games.json'));

/** The engine's result for every position of a game. */
export async function analyse(game, depth) {
  const played = replay(game);
  const { engine, options } = variantOf(game);
  const evals = played.boards.map(finalPosition);
  const search = (jobs, onResult) => analysePositions(jobs, {
    depth, workers: 4, options, createWorker: () => createWorker(engine), signal: new AbortController().signal, onResult,
  });
  const jobs = played.fens.map((fen, index) => ({ fen, index })).filter(j => !evals[j.index]);
  await search(jobs, (i, r) => { evals[i] = r; });
  return completeLines({ played, evals, search });
}

export async function reviewGame(game, depth = 12) {
  const { book } = variantOf(game);
  return buildReview(replay(game), await analyse(game, depth), book ? JSON.parse(read(`../src/${book}`)) : {});
}

/** Saved engine lines, [[score, moves], ...] per position, in the form buildReview wants. */
export const savedEvals = (boards, evals) => evals.map((lines, i) => finalPosition(boards[i]) ?? {
  lines: lines.map(([score, moves]) => ({
    ...(typeof score === 'string' ? { mate: Number(score.slice(1)) } : { cp: score }), pv: moves ? moves.split(' ') : [],
  })),
});

/** Reviews a game with saved engine results, which takes no time. */
export function reviewSaved({ moves, evals }) {
  const played = replay({ moves: moves.split(' ') });
  return buildReview(played, savedEvals(played.boards, evals), openings);
}

export const nameOf = m => `${m.before.moveNumber()}${m.move.color === 'w' ? '.' : '...'}${m.move.san}`;

const STANDS_OUT = new Set(['brilliant', 'great', 'miss', 'mistake', 'blunder']);
export const marksOf = r => r.moves.filter(m => STANDS_OUT.has(m.label)).map(m => `${nameOf(m)} ${m.label}`);
