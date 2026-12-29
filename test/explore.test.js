import test from 'node:test';
import assert from 'node:assert/strict';
import { destinations, dropSquares, judgeLast, movesBetween, pathOf, stepOf } from '../src/core/explore.js';
import { Antichess, Atomic, Chess960, Crazyhouse, copy } from '../src/core/boards.js';
import { Chess } from '../src/vendor/chess.js';
import { replay } from '../src/core/review.js';
import { famous, openings, reviewSaved, savedEvals } from './helpers.js';

test('the board knows where every piece can go', () => {
  const start = destinations(new Chess());
  assert.equal(start.size, 10);
  assert.deepEqual(start.get('e2').sort(), ['e3', 'e4']);
  assert.deepEqual(destinations(new Chess('7k/8/8/8/8/8/8/R3K2R w KQ - 0 1')).get('e1').sort(), ['c1', 'd1', 'd2', 'e2', 'f1', 'f2', 'g1']);
  assert.equal(destinations(new Chess('7k/5KQ1/8/8/8/8/8/8 b - - 0 1')).size, 0, 'checkmate');
  assert.equal(destinations(copy(new Atomic(), '8/8/8/8/8/8/8/K7 b - - 0 1')).size, 0, 'no king left');
});

test('promotion offers every piece, castling in Chess960 goes onto the rook', () => {
  assert.deepEqual(movesBetween(new Chess('7k/P7/8/8/8/8/8/K7 w - - 0 1'), 'a7', 'a8'), ['a7a8q', 'a7a8r', 'a7a8b', 'a7a8n']);
  assert.ok(movesBetween(new Antichess('7k/P7/8/8/8/8/8/K7 w - - 0 1'), 'a7', 'a8').includes('a7a8k'));
  assert.deepEqual(movesBetween(new Chess(), 'e2', 'e5'), []);
  const castle = new Chess960('7k/8/8/8/8/8/8/1R3KR1 w GB - 0 1');
  assert.ok(destinations(castle).get('f1').includes('g1'));
  assert.deepEqual(movesBetween(castle, 'f1', 'g1'), ['f1g1']);
  assert.equal(stepOf(castle, 'f1g1').san, 'O-O');
});

test('Crazyhouse: a piece in hand can go to any empty square, a pawn not to the last ranks', () => {
  const chess = new Crazyhouse('7k/8/8/8/8/8/8/K7[NP] w - - 0 1');
  assert.equal(dropSquares(chess, 'n').length, 62);
  assert.equal(dropSquares(chess, 'p').length, 48);
  assert.deepEqual(dropSquares(chess, 'q'), []);
  assert.equal(stepOf(chess, 'N@g6').san, 'N@g6+');
  assert.equal(destinations(chess).size, 1, 'drops are not moves of a piece on the board');
});

test('an own move is reviewed by the same rules as the game', () => {
  const game = famous['Christiansen - Karpov, Wijk aan Zee 1993'];
  const played = replay({ moves: game.moves.split(' ') });
  const evals = savedEvals(played.boards, game.evals);
  const real = reviewSaved(game).moves;
  const results = new Map(played.fens.map((fen, i) => [fen, evals[i]]));
  const judgeAt = (ply, ucis) => {
    const steps = [];
    for (const uci of ucis) steps.push(stepOf(pathOf(played, ply, steps).boards.at(-1), uci));
    return judgeLast({ played, evals, openings, ply, steps, resultOf: fen => results.get(fen) });
  };
  // The game's own last moves, played as if they were the user's: 11...Bd6 and 12.Qd1.
  const [bd6, qd1] = played.moves.slice(21).map(m => m.from + m.to);
  for (const [m, i] of [[judgeAt(21, [bd6]), 21], [judgeAt(21, [bd6, qd1]), 22]]) {
    assert.deepEqual([m.label, m.text, m.loss], [real[i].label, real[i].text, real[i].loss]);
  }
  assert.equal(judgeAt(21, ['a7a6']), null, 'no result yet');
  // 11...a6 instead, with a result that says it loses nothing.
  const a6 = stepOf(played.boards[21], 'a7a6');
  results.set(a6.fen, { lines: [{ cp: -evals[21].lines[0].cp, pv: ['f1e2'] }] });
  const m = judgeAt(21, ['a7a6']);
  assert.deepEqual([m.move.san, m.label, m.previous.san], ['a6', 'best', played.moves[20].san]);
});
