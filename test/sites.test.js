import test from 'node:test';
import assert from 'node:assert/strict';
import { read, sites } from './helpers.js';
import { replay } from '../src/core/review.js';

const lichess = JSON.parse(read('./fixtures/lichess-finished.json'));
const L = { site: 'lichess', id: 'q7ZvsdUF' };
const C = { site: 'chesscom', id: '1', pool: 'live' };

test('recognises game addresses', () => {
  const p = sites.parseUrl;
  assert.equal(p('https://lichess.org/q7ZvsdUF').id, 'q7ZvsdUF');
  assert.equal(p('https://lichess.org/q7ZvsdUF/black#12').orientation, 'black');
  assert.equal(p('https://lichess.org/q7ZvsdUFabcd').id, 'q7ZvsdUF');
  assert.equal(p('https://www.chess.com/game/live/123').id, '123');
  assert.equal(p('https://www.chess.com/game/123').pool, null);
  assert.equal(p('https://www.chess.com/game/daily/123?move=3').pool, 'daily');
  assert.equal(p('https://www.chess.com/analysis/game/live/123/review').id, '123');
  assert.equal(p('https://www.chess.com/play/online/new').playing, true);
  for (const page of ['variants', 'variants/3-check/game/123', 'de/variants', 'variants?x=1']) {
    assert.equal(p(`https://www.chess.com/${page}`).playing, true, page);
  }
  for (const page of [
    'play', 'play/online', 'de/play/online', 'pt-BR/play/online/new', 'fil/variants', 'play/computer', 'play/coach', 'es/play/friend',
    'live', 'live/game/123', 'daily/game/123', '4-player-chess', 'game', 'game/computer/123', 'de/game/abc', 'game/123abc',
  ]) assert.deepEqual(p(`https://www.chess.com/${page}`), { site: 'chesscom', playing: true }, page);
  for (const page of ['variants/atomic/game/123', 'variants/atomic/game/123/', 'variants/atomic/game/123/45', 'variants/atomic/45/1']) {
    assert.equal(p(`https://www.chess.com/${page}`).playing, true, page);
  }
  for (const page of ['variants/atomic/game/123/45/1', 'de/variants/atomic/game/123/18/3', 'variants/game/123/0/1/']) {
    const ref = p(`https://www.chess.com/${page}`);
    assert.equal(ref.playing, undefined, page);
    assert.equal(ref.id, '123', page);
  }
  assert.equal(p('https://www.chess.com/pt-BR/game/live/123').id, '123');
  for (const page of ['', 'home', 'de/home', 'games', 'games/archive/x', 'article/variants', 'article/play', 'player/live', 'analysis', 'news/view/play']) {
    assert.equal(p(`https://www.chess.com/${page}`), null, page);
  }
});

test('recognises the newer lichess.org/game/ addresses', () => {
  const p = sites.parseUrl;
  assert.deepEqual(p('https://lichess.org/game/AbCd1234'), { site: 'lichess', id: 'AbCd1234', orientation: null });
  assert.equal(p('https://lichess.org/game/AbCd1234/black#77').orientation, 'black');
  assert.equal(p('https://lichess.org/game/AbCd1234abcd').id, 'AbCd1234');
  assert.equal(p('https://lichess.org/game/export/AbCd1234'), null);
});

test('short chess.com links also look for daily games, but never for a new live id', () => {
  const pools = u => sites.candidates(sites.parseUrl(u)).map(c => c.pool);
  assert.deepEqual(pools('https://www.chess.com/game/812345678'), ['live', 'daily']);
  assert.deepEqual(pools('https://www.chess.com/game/999999999999'), ['live']);
  assert.deepEqual(pools('https://www.chess.com/game/daily/812345678'), ['daily']);
});

test('fetching: daily fallback works and "not found" is never called finished', async () => {
  const real = globalThis.fetch;
  const game = { isFinished: true, moveList: 'mC0K', pgnHeaders: {} };
  const asked = [];
  globalThis.fetch = async url => {
    asked.push(url);
    return url.includes('/daily/') ? { ok: true, status: 200, json: async () => ({ game }) } : { ok: false, status: 404 };
  };
  try {
    const daily = await sites.fetchGame(sites.parseUrl('https://www.chess.com/game/812345678'));
    assert.equal(daily.state, 'finished');
    assert.match(daily.game.url, /game\/daily\/812345678/);
    asked.length = 0;
    assert.equal((await sites.fetchGame(sites.parseUrl('https://www.chess.com/game/999999999999'))).state, 'unknown');
    assert.equal(asked.length, 1);
    assert.equal((await sites.fetchGame(sites.parseUrl('https://lichess.org/abcdefgh'))).state, 'none');
  } finally { globalThis.fetch = real; }
});

test('the board opens from your side', () => {
  const game = { isFinished: true, moveList: 'mC0K', pgnHeaders: {} };
  const side = color => sites.readGame(C, { game, players: { bottom: { color } } }).game.orientation;
  assert.equal(side('black'), 'black');
  assert.equal(side('white'), 'white');
  assert.equal(sites.readGame(C, { game }).game.orientation, 'white');
  const page = black => ({ querySelector: () => ({ classList: { contains: () => black } }) });
  assert.equal(sites.boardSide(L, page(true)), 'black');
  assert.equal(sites.boardSide(L, page(false)), 'white');
  assert.equal(sites.boardSide(L, { querySelector: () => null }), null);
});

test('ignores free analysis boards, studies and other pages', () => {
  for (const u of ['https://lichess.org/analysis', 'https://lichess.org/study/abcdefgh', 'https://lichess.org/training',
    'https://lichess.org/', 'https://www.chess.com/analysis', 'https://evil.com/q7ZvsdUF', 'nonsense']) {
    assert.equal(sites.parseUrl(u), null, u);
  }
});

test('lichess: only a known finished status gives a game', () => {
  assert.equal(sites.readGame(L, lichess).state, 'finished');
  for (const [status, state] of [['started', 'live'], ['created', 'live'], ['brandNew', 'unknown'], [undefined, 'unknown']]) {
    const r = sites.readGame(L, { ...lichess, status });
    assert.equal(r.state, state);
    assert.equal(r.game, undefined);
  }
  assert.equal(sites.readGame(L, { ...lichess, variant: 'somethingNew' }).state, 'unsupported');
  assert.equal(sites.readGame(L, { ...lichess, variant: 'constructor' }).state, 'unsupported');
  for (const variant of ['chess960', 'threeCheck', 'kingOfTheHill', 'atomic', 'crazyhouse', 'antichess', 'horde', 'racingKings']) {
    assert.equal(sites.readGame(L, { ...lichess, variant }).game.variant, variant);
    assert.equal(sites.readGame(L, { ...lichess, variant, status: 'started' }).state, 'live');
  }
  assert.equal(sites.readGame(L, { ...lichess, variant: 'fromPosition' }).game.variant, 'standard');
  assert.equal(sites.readGame(L, { ...lichess, variant: 'chess960', status: 'started' }).state, 'live');
});

test('chess.com: only isFinished === true gives a game', () => {
  const game = { isFinished: true, moveList: 'mC0K', pgnHeaders: { White: 'a', Black: 'b', Result: '1-0' } };
  const ok = sites.readGame(C, { game });
  assert.equal(ok.state, 'finished');
  assert.deepEqual(ok.game.moves, ['e2e4', 'e7e5']);
  assert.equal(sites.readGame(C, { game: { ...game, isFinished: false } }).state, 'live');
  for (const bad of [null, {}, { game: {} }, { game: { ...game, isFinished: 'true' } }, { game: { ...game, moveList: 5 } }]) {
    assert.equal(sites.readGame(C, bad).state, 'unknown');
  }
});

test('a request that never gets an answer is given up, and is never called finished', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (url, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
  const alive = setTimeout(() => {}, 5000);   // AbortSignal.timeout does not keep Node running
  try {
    assert.deepEqual(await sites.fetchGame(L, 20), { state: 'unknown', reason: 'The site took too long to answer' });
  } finally { globalThis.fetch = real; clearTimeout(alive); }
});

test('a result shown on a Lichess page is noticed', () => {
  const page = shown => ({ querySelector: q => (shown && q === '.result-wrap' ? {} : null) });
  assert.equal(sites.showsResult(L, page(true)), true);
  assert.equal(sites.showsResult(L, page(false)), false);
  assert.equal(sites.showsResult(C, page(true)), false);
  assert.equal(sites.showsResult(null, page(true)), false);
});

test('knows when a game was won on time', () => {
  const onLichess = facts => sites.readGame(L, { ...lichess, ...facts }).game.wonOnTime;
  assert.equal(onLichess({ status: 'outoftime', winner: 'white' }), true);
  assert.equal(onLichess({ status: 'outoftime', winner: undefined }), false, 'a draw');
  assert.equal(onLichess({ status: 'resign', winner: 'white' }), false);
  const onChesscom = pgnHeaders => sites.readGame(C, { game: { isFinished: true, moveList: 'mC0K', pgnHeaders } }).game.wonOnTime;
  assert.equal(onChesscom({ Termination: 'Ann won on time' }), true);
  assert.equal(onChesscom({ Termination: 'Ann won by resignation' }), false);
  assert.equal(onChesscom({}), false);
});

test('chess.com: Chess960 comes with its starting position, other kinds are refused', () => {
  // Made up: 1. e3 e6, then both castle, written as the king moving onto its rook.
  const fen = '1r3kr1/pppppppp/8/8/8/8/PPPPPPPP/1R3KR1 w GBgb - 0 1';
  const game = { isFinished: true, type: 'chess960', moveList: 'mu0Sfg9!', pgnHeaders: { Variant: 'Chess960', FEN: fen, Result: '1-0' } };
  const { state, game: read960 } = sites.readGame(C, { game });
  assert.equal(state, 'finished');
  assert.deepEqual([read960.variant, read960.startFen], ['chess960', fen]);
  assert.deepEqual(replay(read960).moves.map(m => m.san), ['e3', 'e6', 'O-O', 'O-O']);
  assert.equal(sites.readGame(C, { game: { ...game, isFinished: false } }).state, 'live');
  assert.equal(sites.readGame(C, { game: { ...game, pgnHeaders: { Variant: 'Chess960' } } }).state, 'unknown');
  for (const other of [{ type: 'bughouse' }, { type: 'chess' }, { pgnHeaders: { FEN: fen, Variant: 'Crazyhouse' } }]) {
    assert.equal(sites.readGame(C, { game: { ...game, ...other } }).state, 'unsupported');
  }
});
