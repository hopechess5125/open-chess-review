import test from 'node:test';
import assert from 'node:assert/strict';
import { famous, read, reviewGame, reviewSaved, sites } from './helpers.js';
import { analysePositions } from '../src/core/engine.js';
import { createWorker } from './node-worker.js';
import { VARIANTS } from '../src/core/variants.js';
import { uciOf } from '../src/core/tactics.js';
import { criticalPositions, deepen, mergeDeeper } from '../src/core/critical.js';
import { buildReview, replay } from '../src/core/review.js';

const at = (r, ply) => r.moves[ply - 1];

test("Scholar's mate: the blunder and the mate are named", async () => {
  const r = await reviewGame({ moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#'.split(' ') });
  assert.equal(at(r, 6).label, 'blunder');
  assert.match(at(r, 6).text, /allows a forced checkmate in 1, starting with Qxf7#/);
  assert.equal(at(r, 7).label, 'best');
  assert.match(at(r, 7).text, /checkmate/);
  assert.equal(at(r, 1).label, 'book');
});

test('Opera game: the queen sacrifice is Brilliant', async () => {
  const pgn = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#';
  const r = await reviewGame({ moves: pgn.split(' ') });
  assert.equal(at(r, 33).move.san, 'Rd8#');
  assert.equal(at(r, 31).label, 'brilliant');   // already winning, but the queen sacrifice forces mate
  assert.match(at(r, 31).text, /checkmate in 2/);
  assert.ok(r.accuracy.w > r.accuracy.b);
  assert.deepEqual(r.accuracyAt(33), r.accuracy);
  assert.deepEqual(r.accuracyAt(0), { w: null, b: null });
  assert.equal(r.accuracyAt(1).b, null);
  assert.ok(r.counts.b.brilliant === 0 && r.counts.b.great === 0);
});

test('a blunder shows how it loses, not only the better move', () => {
  const { moves } = reviewSaved(famous['Christiansen - Karpov, Wijk aan Zee 1993']);
  const m = moves.at(-2);
  assert.equal(m.label, 'blunder');
  assert.match(m.text, /^Bd6 allows Qd1, which forks Black's bishop on d6 and knight on h5, winning a knight\./);
  assert.equal(m.afterShown[0].san, 'Qd1');
  assert.equal(m.bestShown[0].san, 'Bc5');
  // Six moves, or a few more when a trade is still going on.
  const quiet = moves.filter(x => x.bestScore.mate === undefined && !x.bestShown.slice(5).some(y => y.open));
  assert.ok(quiet.length > 10 && quiet.every(x => x.bestShown.length <= 6));
  assert.deepEqual(moves[0].afterShown, [], 'good moves show only the best line');
});

test('hanging a queen is explained', async () => {
  const r = await reviewGame({ moves: 'e4 e5 Nf3 Nc6 Bc4 Qg5 d3 Qxg2'.split(' ') });
  assert.equal(at(r, 6).label, 'blunder');
  assert.match(at(r, 6).text, /queen on g5/);
});

test('a real Lichess game reviews from start to finish', async () => {
  const { game } = sites.readGame({ site: 'lichess', id: 'q7ZvsdUF' }, JSON.parse(read('./fixtures/lichess-finished.json')));
  const r = await reviewGame(game, 10);
  assert.equal(r.moves.length, game.moves.length);
  for (const m of r.moves) {
    assert.ok(m.text.length > 10);
    assert.doesNotMatch(m.text, /undefined|null|NaN|\.\./, m.text);
  }
  assert.match(r.opening, /Marshall Gambit/);
});

test('aborting stops the engine at once', async () => {
  const stop = new AbortController();
  const jobs = Array.from({ length: 50 }, (_, index) => ({ index, fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3' }));
  let results = 0;
  const run = analysePositions(jobs, { depth: 20, workers: 2, options: {}, createWorker: () => createWorker(VARIANTS.standard.engine), signal: stop.signal, onResult: () => results++ });
  setTimeout(() => stop.abort(), 700);
  const t = Date.now();
  assert.equal(await run, false);
  assert.ok(Date.now() - t < 1500);
  const seen = results;
  await new Promise(r => setTimeout(r, 300));
  assert.equal(results, seen);
});

test('critical positions get deeper results, only where a move has them on both sides', async () => {
  const played = replay({ moves: ['e4', 'e5', 'Qh5', 'Nc6', 'a3', 'Nf6'] });
  // Any legal move that was not the one played will do as the engine's choice.
  const result = (i, cp) => ({ lines: [{ cp, pv: [played.boards[i].moves({ verbose: true }).map(uciOf).find(u => u !== (played.moves[i] && uciOf(played.moves[i])))] }] });
  const evals = [30, -30, 30, 0, 20, 400, 0].map((cp, i) => result(i, cp));   // a3 loses a lot
  const before = buildReview(played, evals, {}).moves;
  // The unused chance (a Miss) comes before the mistake that gave it.
  assert.deepEqual([before[4].label, before[5].label], ['blunder', 'miss']);
  assert.deepEqual(criticalPositions(before).slice(0, 3), [5, 6, 4]);

  const [deep4, deep5] = [result(4, 10), result(5, 15)];
  assert.deepEqual(mergeDeeper(evals, new Map([[4, deep4]])), evals);                     // one side only: not used
  const both = mergeDeeper(evals, new Map([[4, deep4], [5, deep5]]));
  assert.deepEqual([both[3], both[4], both[5], both[6]], [evals[3], deep4, deep5, evals[6]]);

  // Stopped early: what was finished is used, and nothing else is searched.
  const deeper = new Map();
  let calls = 0;
  const best = await deepen({ played, evals, openings: {}, deeper, search: async jobs => {
    calls++;
    for (const j of jobs.slice(0, 2)) deeper.set(j.index, result(j.index, 1));
    return false;
  } });
  assert.equal(calls, 1);
  assert.deepEqual(best.map((e, i) => e !== evals[i] && i).filter(Boolean), [...deeper.keys()].sort());
  assert.deepEqual(evals[4].lines[0].cp, 20, 'the first results are left alone');
});

test('giving away a piece is a Blunder, a center pawn is not', async () => {
  const last = async moves => (await reviewGame({ moves: moves.split(' ') }, 14)).moves.at(-1);
  for (const moves of ['d4 d5 c4 e6 Nc3 Nf6 Nxd5', 'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Ne5 O-O Nxf7', 'e4 e5 Nf3 Nc6 Bc4 Be7 Ng5']) {
    assert.equal((await last(moves)).label, 'blunder', moves);
  }
  for (const moves of ['d4 d5 Bf4 Nf6 e3 e5', 'e4 e5 Nf3 Nc6 Bc4 d5', 'e4 e5 Nf3 a6']) {
    assert.equal((await last(moves)).label, 'mistake', moves);
  }
});

test('a known opening move that gives away a piece is a Blunder, other gambits stay Book', async () => {
  const irish = await reviewGame({ moves: 'e4 e5 Nf3 Nc6 Nxe5 Nxe5'.split(' ') }, 14);
  assert.deepEqual(irish.moves.map(m => m.label), ['book', 'book', 'book', 'book', 'blunder', 'book']);
  assert.match(irish.opening, /Irish Gambit/);
  assert.ok(criticalPositions(irish.moves).includes(5));   // and it gets the deeper check
  for (const moves of ['e4 e5 f4 exf4', 'd4 d5 c4 dxc4', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4', 'd4 Nf6 c4 e5', 'e4 c5 d4 cxd4 c3 dxc3']) {
    const { moves: reviewed } = await reviewGame({ moves: moves.split(' ') }, 14);
    assert.ok(reviewed.every(m => m.label === 'book'), moves);
  }
});
