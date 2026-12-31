import test from 'node:test';
import assert from 'node:assert/strict';
import { sites } from './helpers.js';
import { replay } from '../src/core/review.js';

const ref = sites.parseUrl('https://www.chess.com/variants/atomic/game/123/6/1');
// Made up, in the form of Chess.com's variant PGN.
const PGN = `[Site "https://www.chess.com/variants/game/123"]
[White "Ann"]
[Black "Bob"]
[Result "1-0"]
[BlackElo "1500"]
[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1 - - atm/a"]
[GameOver "1"]
[Termination "Resigned"]
[Variant "Atomic"]
[WhiteElo "1600"]
[CurrentMove "6"]

1. Nf3 {[%clk 0:03:00] [%ts 1000]}
1... f6 {[%clk 0:02:58] [%ts 3000]}
2. Nd4 {[%clk 0:02:57] [%ts 5000]}
2... e5 {[%clk 0:02:55] [%ts 8000]}
3. Ne6 {[%clk 0:02:53] [%ts 11000]}
3:B. R {[%clk 0:02:51] [%ts 14000]} 1-0`;
const page = (text, fields = []) => ({ body: { textContent: text }, querySelectorAll: () => fields.map(value => ({ value })) });
const read = (text, fields) => sites.readVariantPage(ref, page(text, fields));

test('the PGN is found anywhere on the page', () => {
  for (const answer of [read(`Chat PGN ${PGN} Play Exit`), read('Chat', ['', PGN]), read(`Chat${PGN.replaceAll('\n', '')}Please be nice`)]) {
    assert.equal(answer.state, 'finished');
    const { game } = answer;
    assert.deepEqual(game.moves, ['Nf3', 'f6', 'Nd4', 'e5', 'Ne6']);
    assert.deepEqual([game.variant, game.result, game.white.name, game.white.rating, game.black.name], ['atomic', '1-0', 'Ann', 1600, 'Bob']);
    assert.equal(game.url, 'https://www.chess.com/variants/atomic/game/123/6/1');
    assert.equal(replay(game).moves.length, 5);
  }
});

test('without a PGN, or with that of another game, there is no game to review', () => {
  for (const text of ['', 'Chat', PGN.replace('game/123', 'game/1123'), PGN.replace('game/123', 'game/1234')]) {
    assert.deepEqual(read(text), { state: 'finished' });
  }
});

test('only GameOver 1 counts as over', () => {
  for (const text of [PGN.replace('GameOver "1"', 'GameOver "0"'), PGN.replace('[GameOver "1"]\n', '')]) {
    assert.deepEqual(read(text), { state: 'live' });
  }
});

test('nothing is guessed: unknown variants and unreadable or cut-off moves are refused', () => {
  assert.match(read(PGN.replace('"Atomic"', '"Duck"')).reason, /variant/);
  assert.match(read(PGN.replace('"Atomic"', '"constructor"')).reason, /variant/);
  for (const text of [
    PGN.replace('Ne6', 'Ne6-d4,e5'), PGN.replace('Ne6', '???'), PGN.slice(0, PGN.indexOf('3. Ne6')),
    PGN.replace('} 1-0', '} 0-1'), PGN.replace('2... e5', '2:B. R'),
  ]) {
    const answer = read(text);
    assert.equal(answer.state, 'unsupported');
    assert.equal(answer.game, undefined);
    assert.match(answer.reason, /could not be read/);
  }
});

test('castling, promotions, captures and draws are read', () => {
  const moves = '1. O-O {a}\n1... exd8=Q+ {b}\n2. O-O-O# {c}\n2... Rab1 {d} 1/2-1/2';
  const { game } = read(PGN.replace(/1\. Nf3[^]*/, moves).replace('"1-0"', '"1/2-1/2"'));
  assert.deepEqual(game.moves, ['O-O', 'exd8=Q+', 'O-O-O#', 'Rab1']);
  assert.equal(game.result, '½-½');
});

const USUAL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const variantPgn = (name, fen, moves, result = '1-0', ending = 'Resigned') => PGN.replace('"Atomic"', `"${name}"`)
  .replace(/FEN "[^"]*"/, `FEN "${fen}"`).replace(/1\. Nf3[^]*/, `${moves} ${result}`).replace('"1-0"', `"${result}"`).replace('"Resigned"', `"${ending}"`);

test('every Chess.com variant that we know replays by its own rules', () => {
  for (const [name, variant, fen, moves] of [
    ['Atomic', 'atomic', `${USUAL} - - atm/a`, '1. e4 1... d5 2. exd5'],
    ['Giveaway', 'antichess', `${USUAL} - - prm/p8qrbn#k gvw/a slm/w`, '1. e3 1... b5 2. Bxb5 2... T'],
    ['Crazyhouse', 'crazyhouse', `&8&8a${USUAL} - - czh/a`, '1. e4 1... d5 2. exd5 2... Qxd5 3. @e4 3... @e6 4. exd5'],
    ['King of the Hill', 'kingOfTheHill', 'rnbqkbnr/pppppppp/8/3^2^2a5/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', '1. e3 1... e6 2. Ke2 2... a6 3. Kd3 3... a5 4. Kd4#'],
    ['3 Check', 'threeCheck', 'rnbq+3kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQ+3KBNR w KQkq - 0 1', '1. e4 1... f6 2. Qh5+ 2... g6 3. Qxg6+'],
    ['Horde', 'horde', 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1 - - bar/0/', '1. e5 1... d6 2. e4'],
    ['Racing Kings', 'racingKings', '^8a8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w 3:Q7:q - 0 1 - - tbo/a', '1. Kh3 1... Ka3 2. Kh4'],
  ]) {
    const { state, game, reason } = read(variantPgn(name, fen, moves));
    assert.equal(state, 'finished', `${name}: ${reason}`);
    assert.equal(game.variant, variant);
    assert.ok(replay(game).moves.length === game.moves.length && game.moves.length >= 3, name);
    const [board, ...rest] = fen.split(' ');
    const custom = read(variantPgn(name, [board.replace('/8/', '/7P/').replace('/pppppppp/', '/ppppppp1/').replace('3^2', '2^3').replace('+3', '+5'), ...rest].join(' '), moves));
    assert.match(custom.reason, /custom starting position/, name);
  }
});

test('a dropped pawn gets its letter', () => {
  const { game } = read(variantPgn('Crazyhouse', `&8&8a${USUAL}`, '1. @h6+ 1... Q@b3+ 2. N@e4#'));
  assert.deepEqual(game.moves, ['P@h6+', 'Q@b3+', 'N@e4#']);
});

test('Giveaway: a pawn can become a king, but castling is not in our rules', () => {
  assert.deepEqual(read(variantPgn('Giveaway', USUAL, '1. a8=K 1... b1=N')).game.moves, ['a8=K', 'b1=N']);
  assert.match(read(variantPgn('Giveaway', USUAL, '1. O-O 1... b1=N')).reason, /castling/);
});

test('a variant game won on time', () => {
  const won = (result, ending) => read(variantPgn('Atomic', USUAL, '1. e4 1... e5 2. T', result, ending)).game.wonOnTime;
  assert.equal(won('0-1', 'Forfeit on time'), true);
  assert.equal(won('1/2-1/2', 'Forfeit on time'), false);
  assert.equal(won('0-1', 'Resigned'), false);
});
