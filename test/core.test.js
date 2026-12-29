import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../src/vendor/chess.js';
import { read } from './helpers.js';
import { gameAccuracy, winPercent, shortScore } from '../src/core/score.js';
import { parseInfo } from '../src/core/engine.js';
import { shownLine, alreadyHanging, capturable, exchange, isPassedPawn, motifs, playLine } from '../src/core/tactics.js';
import { BANDS, classify, sacrificed } from '../src/core/classify.js';
import { strengths } from '../src/core/explain.js';
import { divide, phaseAccuracy } from '../src/core/phases.js';
import { nextKeyMoment } from '../src/core/key-moments.js';
import { projectedMs, roughly, sampleFirst } from '../src/core/speed.js';
import { buildReview, replay } from '../src/core/review.js';

const motifsOf = (fen, san) => {
  const before = new Chess(fen);
  const after = new Chess(fen);
  return motifs(before, after, after.move(san)).map(f => f.kind);
};

test('accuracy matches what Lichess itself reports for the same evaluations', () => {
  const g = JSON.parse(read('./fixtures/lichess-finished.json'));
  const scores = [{ cp: 15 }, ...g.analysis.map(a => (a.mate !== undefined ? { mate: a.mate } : { cp: a.eval }))];
  const acc = gameAccuracy(scores.map(winPercent));
  assert.ok(Math.abs(acc.w - g.players.white.analysis.accuracy) <= 1, `white ${acc.w}`);
  assert.ok(Math.abs(acc.b - g.players.black.analysis.accuracy) <= 1, `black ${acc.b}`);
});

test('game phases and their accuracy match Lichess', () => {
  const g = JSON.parse(read('./fixtures/lichess-finished.json'));
  const { fens } = replay({ moves: g.moves.split(' ') });
  assert.deepEqual(divide(fens), { middle: g.division.middle, end: g.division.end });
  const wins = [{ cp: 15 }, ...g.analysis.map(a => (a.mate !== undefined ? { mate: a.mate } : { cp: a.eval }))].map(winPercent);
  while (wins.length < fens.length) wins.push(wins.at(-1));
  for (const p of phaseAccuracy(fens, wins)) {
    const key = p.name.toLowerCase();
    assert.ok(Math.abs(p.accuracy.w - g.players.white.analysis.phases[key]) <= 1, `${key} white`);
    assert.ok(Math.abs(p.accuracy.b - g.players.black.analysis.phases[key]) <= 1, `${key} black`);
  }
});

test('taking back is never Great, taking a piece elsewhere can be', () => {
  // Queens come off on d8; Black must take back or lose a queen.
  const chess = new Chess('3qk3/8/8/8/8/8/3Q4/4K3 w - - 0 1');
  const previous = chess.move('Qxd8+');
  const before = new Chess(chess.fen());
  const move = chess.move('Kxd8');
  const m = { before, after: chess, move, previous, isBest: true, score: { cp: 400 }, legalMoves: 3, loss: 0, opponentLoss: 30, winBefore: 80, winAfter: 80, secondWin: 5 };
  assert.equal(classify(m), 'best');
  assert.equal(classify({ ...m, previous: { ...previous, to: 'a1' } }), 'great');
});

test('leaving a piece under attack is a sacrifice only when there was a choice', () => {
  const offer = (fen, san) => {
    const after = new Chess(fen);
    const move = after.move(san);
    return sacrificed(new Chess(fen), after, move, { cp: 0 })?.square ?? null;
  };
  // The knight on e5 is attacked by the d6 pawn. Capturing elsewhere offers it...
  assert.equal(offer('1n2k1nr/7p/3p4/4N3/8/8/p6P/R3K1NR w - - 0 1', 'Rxa2'), 'e5');
  // ...a quiet move merely leaves it there...
  assert.equal(offer('1n2k1nr/7p/3p4/4N3/8/8/p6P/R3K1NR w - - 0 1', 'Kd2'), null);
  // ...and in check there was no choice.
  assert.equal(offer('1n2k1nr/7p/3p4/4N3/8/8/3p3P/R3K1NR w - - 0 1', 'Kxd2'), null);
  assert.equal(offer('4k3/8/3p4/8/8/5N2/8/4K3 w - - 0 1', 'Ne5'), 'e5');
});

test('looking for hanging pieces works while in check', () => {
  // White is in check from the bishop on c3, which once crashed the review.
  const chess = new Chess('r3k2r/ppp2ppp/5n2/6B1/4P3/2b2Q2/PPP2PPP/R3K2R w KQkq - 0 1');
  assert.ok(chess.inCheck());
  assert.ok(alreadyHanging(chess).every(t => t.type !== 'k'));
});

test('a short game has only an opening', () => {
  const { fens } = replay({ moves: ['e4', 'e5', 'Nf3', 'Nc6'] });
  assert.deepEqual(phaseAccuracy(fens, [50, 52, 51, 52, 51]).map(p => Boolean(p.accuracy)), [true, false, false]);
});

test('key moments: finds the reviewed side\'s next one, skips quiet moves and the other side, ends cleanly', () => {
  const moves = ['best', 'mistake', 'blunder', 'good', 'great', 'miss'].map((label, i) => ({ label, ply: i + 1, move: { color: 'wb'[i % 2] } }));
  assert.deepEqual([0, 3, 5].map(p => nextKeyMoment(moves, p, 'w')), [3, 5, null]);
  assert.deepEqual([0, 2, 6].map(p => nextKeyMoment(moves, p, 'b')), [2, 6, null]);
});

test('label limits: 2, 5, 8 and 25 points', () => {
  const label = loss => BANDS.find(([l]) => loss <= l)[1];
  assert.deepEqual([1, 4, 7.9, 8.1, 24.9, 25.1].map(label), ['excellent', 'good', 'inaccuracy', 'mistake', 'mistake', 'blunder']);
});

test('a Miss needs a chance: a slip of the opponent that gave an equal or winning position', () => {
  const chess = new Chess();
  const m = { before: chess, after: chess, move: { from: 'a2', to: 'a3', piece: 'p' }, legalMoves: 20, isBest: false, previous: null,
    winBefore: 60, winAfter: 30, loss: 30, secondWin: 55, opponentLoss: 12, score: { cp: -230 }, bestScore: { cp: 110 } };
  assert.equal(classify(m), 'miss');   // also when the player ends up losing
  assert.equal(classify({ ...m, opponentLoss: 9 }), 'blunder');
  assert.equal(classify({ ...m, winBefore: 40, winAfter: 10 }), 'blunder');
  assert.equal(classify({ ...m, winAfter: 53, loss: 7 }), 'inaccuracy');
});

test('a slower checkmate than possible is Excellent, not Best', () => {
  const chess = new Chess();
  const m = { before: chess, after: chess, move: { from: 'a2', to: 'a3', piece: 'p' }, legalMoves: 20, isBest: false, loss: 0,
    winBefore: 100, winAfter: 100, secondWin: 100, opponentLoss: 0, previous: null, score: { mate: 6 } };
  assert.equal(classify({ ...m, bestScore: { mate: 2 } }), 'excellent');
  assert.equal(classify({ ...m, bestScore: { cp: 900 } }), 'best');
});

test('reads engine output and skips inexact scores', () => {
  const i = parseInfo('info depth 12 seldepth 17 multipv 2 score mate -3 nodes 9 nps 6 hashfull 0 time 15 pv d3e5 f6e5');
  assert.deepEqual(i, { depth: 12, rank: 2, mate: -3, pv: ['d3e5', 'f6e5'] });
  assert.equal(parseInfo('info depth 12 seldepth 17 multipv 1 score cp 3 lowerbound nodes 9 time 1 pv d3e5'), null);
});

test('exchanges count recaptures and respect pins', () => {
  assert.equal(exchange(new Chess('4k3/8/3p4/4n3/8/8/4R3/4K3 w - - 0 1'), 'e5'), 0);  // guarded by a pawn
  assert.equal(exchange(new Chess('4k3/8/8/4n3/8/8/4R3/4K3 w - - 0 1'), 'e5'), 3);    // undefended
  assert.equal(exchange(new Chess('4k3/4q3/8/8/8/2n5/4R3/4K3 b - - 0 1'), 'e2'), 5);
  assert.equal(capturable(new Chess('4k3/8/3p4/4n3/8/8/4R3/4K3 w - - 0 1')).length, 0);
});

test('finds forks, pins, skewers and discovered attacks', () => {
  assert.deepEqual(motifsOf('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+'), ['fork']);
  assert.ok(motifsOf('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'Bb5').includes('pin'));
  assert.ok(motifsOf('8/8/8/q2k4/8/8/8/5K1R w - - 0 1', 'Rh5+').includes('skewer'));
  assert.ok(motifsOf('4q1k1/8/8/8/4N3/8/8/4RK2 w - - 0 1', 'Nc3').includes('discovered'));
  assert.deepEqual(motifsOf('4k3/8/8/8/8/8/8/4KB2 w - - 0 1', 'Bb5+'), []);
});

test('a fork by a piece that can simply be taken is not called a fork', () => {
  assert.deepEqual(motifsOf('r3k3/1b1b4/3b4/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+'), []);
});

test('lines are counted after the trade is over', () => {
  const l = playLine(new Chess('4k3/8/3p4/4n3/8/8/4R3/4K3 w - - 0 1'), ['e2e5'], 'w');
  assert.equal(l.net, -2);
});

test('passed pawns', () => {
  assert.equal(isPassedPawn(new Chess('4k3/8/8/3P4/8/8/8/4K3 w - - 0 1'), 'd5', 'w'), true);
  assert.equal(isPassedPawn(new Chess('4k3/2p5/8/3P4/8/8/8/4K3 w - - 0 1'), 'd5', 'w'), false);
});

test('reasons name the right thing', () => {
  assert.match(strengths(new Chess('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1'), 'd5c7', ['d5c7', 'e8d7', 'c7a8', 'd7c6', 'a8b6'], { cp: 300 }), /^forks Black's king on e8 and rook on a8, winning a rook$/);
  assert.match(strengths(new Chess('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1'), 'a1a8', ['a1a8'], { mate: 1 }), /delivers checkmate/);
  assert.match(strengths(new Chess('4k3/8/8/4n3/8/8/4R3/4K3 w - - 0 1'), 'e2e5', ['e2e5'], { cp: 500 }), /captures the undefended knight on e5/);
});

test('a shown line never stops in the middle of a trade', () => {
  const sans = (line, max) => shownLine(new Chess('4k3/8/2n5/3p4/8/2N5/8/3RK3 w - - 0 1'), line, max).map(m => m.san);
  const trade = ['e1f1', 'e8f8', 'c3d5', 'c6e7', 'd5e7', 'f8e7'];
  assert.deepEqual(sans(trade, 2), ['Kf1', 'Kf8']);
  assert.deepEqual(sans(trade, 5), ['Kf1', 'Kf8', 'Nxd5', 'Ne7', 'Nxe7', 'Kxe7'], 'the recapture is included');
  assert.deepEqual(sans(trade.slice(0, 5), 5), ['Kf1', 'Kf8', 'Nxd5', 'Ne7'], 'or the trade is left out');
});

test('speed check: samples the whole game and projects the total time', () => {
  const jobs = Array.from({ length: 80 }, (_, index) => ({ index }));
  const order = sampleFirst(jobs, 4).map(j => j.index);
  assert.deepEqual(order.slice(0, 4), [10, 30, 50, 70]);
  assert.deepEqual([...order].sort((a, b) => a - b), jobs.map(j => j.index));   // every position once
  assert.equal(sampleFirst(jobs.slice(0, 3), 4).length, 3);

  assert.equal(projectedMs({ elapsed: 4000, done: 8, running: 8, total: 72 }), 24000);
  assert.equal(projectedMs({ elapsed: 10000, done: 0, running: 1, total: 72 }), 1440000);   // nothing finished yet
  assert.equal(projectedMs({ elapsed: 3000, done: 3, running: 0, total: 3 }), 3000);
  assert.deepEqual([70000, 240000].map(roughly), ['over a minute', 'about 4 minutes']);
});

test('the evaluation bar shows who is better, in a few characters', () => {
  const shown = [{ cp: -250 }, { cp: 110 }, { cp: 0 }, { cp: -1010 }, { cp: 996 }, { cp: 2340 }, { mate: -3 }, { mate: 12 }].map(shortScore);
  assert.deepEqual(shown, ['-2.5', '+1.1', '0.0', '-10', '+10', '+23', '-M3', 'M12']);
});

test('a quiet move in a lost position is not praised', () => {
  const chess = new Chess('7k/8/8/8/8/6qq/8/K7 w - - 0 1');
  const { moves } = buildReview({ boards: [chess, new Chess('7k/8/8/8/8/6qq/K7/8 b - - 1 1')], fens: ['7k/8/8/8/8/6qq/8/K7 w - - 0 1', '7k/8/8/8/8/6qq/K7/8 b - - 1 1'],
    moves: [new Chess(chess.fen()).move('Ka2')] }, [{ lines: [{ cp: -900, pv: ['a1b1'] }] }, { lines: [{ cp: 900, pv: ['g3b3'] }] }], {});
  assert.equal(moves[0].text, 'Ka2 is as good as any other move, but White is already losing.');
});
