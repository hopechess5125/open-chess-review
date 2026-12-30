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
  const duck = sites.parseUrl('https://www.chess.com/variants/duck-chess/game/123/6/1');
  assert.match(sites.readVariantPage(duck, page('')).reason, /variant/);
});

test('castling, promotions, captures and draws are read', () => {
  const moves = '1. O-O {a}\n1... exd8=Q+ {b}\n2. O-O-O# {c}\n2... Rab1 {d} 1/2-1/2';
  const { game } = read(PGN.replace(/1\. Nf3[^]*/, moves).replace('"1-0"', '"1/2-1/2"'));
  assert.deepEqual(game.moves, ['O-O', 'exd8=Q+', 'O-O-O#', 'Rab1']);
  assert.equal(game.result, '½-½');
});
