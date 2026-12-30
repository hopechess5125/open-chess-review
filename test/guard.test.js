import test from 'node:test';
import assert from 'node:assert/strict';
import { sites } from './helpers.js';
import { createGuard, findBlockers, siteNames } from '../src/core/guard.js';
import { describeTab } from '../src/core/tab-status.js';

const SITES = ['https://lichess.org/*', 'https://www.chess.com/*'];
const api = (tabs, answers, permitted = true, sites = SITES) => ({
  runtime: { getManifest: () => ({ host_permissions: sites }) },
  permissions: { contains: async () => permitted },
  tabs: {
    query: async () => tabs,
    sendMessage: async id => { if (!(id in answers)) throw new Error('no receiver'); return answers[id]; },
  },
});
const GAME = 'https://lichess.org/q7ZvsdUF';
const kinds = async (...a) => (await findBlockers(api(...a), sites.parseUrl, undefined, 50)).map(b => b.kind);

test('runs with no games or only finished games open', async () => {
  assert.deepEqual(await kinds([], {}), []);
  assert.deepEqual(await kinds([{ id: 1, url: GAME }, { id: 2, url: 'https://lichess.org/' }], { 1: { state: 'finished' } }), []);
});
test('a live game in any tab blocks', async () => {
  assert.deepEqual(await kinds([{ id: 1, url: GAME }, { id: 2, url: GAME }], { 1: { state: 'finished' }, 2: { state: 'live' } }), ['live']);
  assert.deepEqual(await kinds([{ id: 1, url: 'https://www.chess.com/play/online' }], {}), ['live']);
});
test('a Chess.com variants page blocks', async () => {
  assert.deepEqual(await kinds([{ id: 1, url: 'https://www.chess.com/variants/atomic/game/123' }], {}), ['live']);
});
test('a finished Chess.com variant game does not block, unless its PGN says it is not over', async () => {
  const url = 'https://www.chess.com/variants/atomic/game/123/45/1';
  assert.deepEqual(await kinds([{ id: 1, url }], { 1: { state: 'finished' } }), []);
  assert.deepEqual(await kinds([{ id: 1, url }], { 1: { state: 'live' } }), ['live']);
  assert.deepEqual(await kinds([{ id: 1, url }], {}), ['unclear']);
});
test('a live game at the newer lichess address blocks', async () => {
  const url = 'https://lichess.org/game/AbCd1234';
  assert.deepEqual(await kinds([{ id: 1, url }], { 1: { state: 'live' } }), ['live']);
  assert.deepEqual(await kinds([{ id: 1, url }], {}), ['unclear']);
});
test('the popup says what is going on in the tab', async () => {
  const say = (url, answers = {}, permitted = true) => describeTab(api([], answers, permitted), sites.parseUrl, { id: 1, url }, 50);
  const url = 'https://lichess.org/game/AbCd1234';
  assert.match(await say(url, { 1: { state: 'finished' } }), /Finished game found/);
  assert.match(await say(url, { 1: { state: 'live' } }), /in progress/);
  assert.match(await say(url, { 1: { state: 'unknown', reason: 'The site answered with error 500' } }), /error 500/);
  assert.match(await say(url, { 1: { state: 'unsupported', reason: 'Only standard chess can be reviewed' } }), /Only standard/);
  assert.match(await say(url), /Reload this page/);
  assert.match(await say(url, {}, false), /Allow access/);
  assert.match(await say('https://lichess.org/analysis'), /not a game page/);
  assert.match(await say(undefined), /not a game page/);
});
test('anything unclear blocks', async () => {
  assert.deepEqual(await kinds([{ id: 1, url: GAME }], {}), ['unclear']);
  assert.deepEqual(await kinds([{ id: 1, url: GAME }], { 1: { state: 'unknown' } }), ['unclear']);
  assert.deepEqual(await kinds([{ id: 1, url: GAME }], { 1: undefined }), ['unclear']);
  assert.deepEqual(await kinds([], {}, false), ['permission']);
});
test('a tab that never answers blocks', async () => {
  const a = api([{ id: 1, url: GAME }], {});
  a.tabs.sendMessage = () => new Promise(() => {});
  assert.equal((await findBlockers(a, sites.parseUrl, undefined, 20))[0].kind, 'unclear');
});

test('a live game is reported at once, also next to a tab that never answers', async () => {
  const a = api([{ id: 1, url: GAME }, { id: 2, url: GAME }], {});
  a.tabs.sendMessage = id => (id === 2 ? Promise.resolve({ state: 'live' }) : new Promise(() => {}));
  const found = [];
  const all = findBlockers(a, sites.parseUrl, b => found.push(b.kind), 40);
  await new Promise(done => setTimeout(done, 10));
  assert.deepEqual(found, ['live']);
  assert.deepEqual((await all).map(b => b.kind), ['unclear', 'live']);
});

/** A guard whose checks are answered by hand, in any order. */
function manualGuard() {
  const checks = [];
  const log = [];
  const guard = createGuard({
    find: onBlocker => new Promise((safe, fail) => checks.push({ onBlocker, answer: safe, fail })),
    onFound: b => log.push(`found ${b.kind}`),
    onBlocked: list => log.push(`blocked ${list.map(b => b.kind)}`),
    onSafe: () => log.push('safe'),
  });
  return { checks, log, start: () => { guard(); }, settle: () => new Promise(done => setImmediate(done)) };
}
test('a reason to stop counts even when a newer check has started', async () => {
  const g = manualGuard();
  g.start(); g.start();
  g.checks[0].onBlocker({ kind: 'live' });
  assert.deepEqual(g.log, ['found live']);
  g.checks[0].answer([{ kind: 'live' }]);
  await g.settle();
  assert.deepEqual(g.log, ['found live', 'blocked live']);
});
test('only the newest check can say that it is safe', async () => {
  const g = manualGuard();
  g.start(); g.start();
  g.checks[0].answer([]);
  await g.settle();
  assert.deepEqual(g.log, []);
  g.checks[1].answer([]);
  await g.settle();
  assert.deepEqual(g.log, ['safe']);
});
test('an older check no longer counts after a newer one finished', async () => {
  const g = manualGuard();
  g.start(); g.start();
  g.checks[1].answer([]);
  await g.settle();
  g.checks[0].onBlocker({ kind: 'unclear' });
  g.checks[0].answer([{ kind: 'unclear' }]);
  await g.settle();
  assert.deepEqual(g.log, ['safe']);
});
test('a check that fails blocks', async () => {
  const g = manualGuard();
  g.start();
  g.checks[0].fail(new Error('no tabs'));
  await g.settle();
  assert.deepEqual(g.log, ['blocked unclear']);
});

test('a Lichess-only build asks only for Lichess', async () => {
  const a = api([], {}, true, ['https://lichess.org/*']);
  const asked = [];
  a.permissions.contains = async ({ origins }) => { asked.push(...origins); return true; };
  a.tabs.query = async ({ url }) => { asked.push(...url); return []; };
  assert.deepEqual(await findBlockers(a, sites.parseUrl), []);
  assert.deepEqual([...new Set(asked)], ['https://lichess.org/*']);
  assert.equal(siteNames(a), 'lichess.org');
  assert.equal(siteNames(api([], {}), 'or'), 'lichess.org or chess.com');
});
