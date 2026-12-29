import test from 'node:test';
import assert from 'node:assert/strict';
import { completeLines } from '../src/core/lines.js';
import { replay } from '../src/core/review.js';

const played = replay({ moves: ['e4', 'e5', 'Nf3'] });
const long = ['g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6'];
const result = (cp, pv) => ({ lines: [{ cp, pv }, { cp: cp - 10, pv: ['a2a3'] }] });
// e4 was best, ...e5 was not (c5 was), and Nf3 was.
const evals = [result(30, ['e2e4']), result(-25, ['c7c5']), result(30, long.slice(0, 2)), result(-30, long.slice(1))];
evals[3].lines[0].pv.push('e1g1');

test('short lines are searched further, or continue with the line of the next position', async () => {
  const asked = [];
  const done = await completeLines({ played, evals, search: async (jobs, onResult) => {
    asked.push(jobs);
    for (const { index } of jobs) onResult(index, { lines: [{ cp: 0, pv: asked.length === 1 ? ['g1f3', 'x'] : ['d7d6', 'd2d4', 'c5d4', 'f3d4'] }] });
    return true;
  } });
  const lines = done.map(e => e.lines[0].pv);
  // The reply comes first, and is then searched on its own.
  assert.deepEqual(asked.map(jobs => jobs.map(j => j.index)), [[1], [1]]);
  assert.match(asked[0][0].fen, /^rnbqkbnr\/pp1ppppp\/8\/2p5\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);
  assert.deepEqual(lines[1], ['c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4']);
  assert.deepEqual(lines[0], ['e2e4', ...lines[1]]);
  assert.deepEqual(lines[2], [long[0], ...lines[3]]);
  assert.deepEqual(done.map(e => [e.lines[0].cp, e.lines[1]]), evals.map(e => [e.lines[0].cp, e.lines[1]]), 'scores stay');
  assert.deepEqual(evals[1].lines[0].pv, ['c7c5'], 'the first results are left alone');
});

test('a stopped search and a finished game leave the line as it is', async () => {
  let calls = 0;
  const same = await completeLines({ played, evals, search: async () => { calls++; return false; } });
  assert.equal(calls, 1);
  assert.deepEqual(same[1], evals[1]);
  const mate = replay({ moves: ['f3', 'e5', 'g4', 'a6'] });
  const over = [result(0, long), result(0, long), result(0, long), { lines: [{ mate: 1, pv: ['d8h4'] }] }, result(0, long)];
  await completeLines({ played: mate, evals: over, search: async () => assert.fail('checkmate is the end of the line') });
});
