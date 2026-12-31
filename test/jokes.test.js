import test from 'node:test';
import assert from 'node:assert/strict';
import { famous, reviewGame, reviewSaved } from './helpers.js';
import { Antichess, copy } from '../src/core/boards.js';
import { jokesFor } from '../src/core/jokes.js';
import { uciMove } from '../src/core/tactics.js';
import { Chess } from '../src/vendor/chess.js';

/** A reviewed move, with the engine's numbers filled in by hand. */
function played(fen, uci, facts = {}, Board = Chess) {
  const before = new Board(fen);
  const after = copy(before);
  const move = after.move(uciMove(uci));
  const { best = uci, reply, ...rest } = facts;
  return {
    before, after, move, uci, bestUci: best, isBest: best === uci, bestSan: copy(before).move(uciMove(best)).san,
    reply: reply ? copy(after).move(uciMove(reply)) : null, legalMoves: before.moves().length,
    label: 'good', loss: 0, opponentLoss: 0, winBefore: 60, winAfter: 60, score: { cp: 50 }, bestScore: { cp: 50 }, ...rest,
  };
}
const only = m => jokesFor([m]).get(m) ?? null;
const text = (...args) => only(played(...args))?.text ?? null;
const instead = (...args) => only(played(...args)).instead;

const ROOK = '6k1/5ppp/3p4/8/8/8/5PPP/4R1K1 w - - 0 30';
const QUEEN = ROOK.replace('4R1K1', '4Q1K1');

test('THE ROOOOK: sacrificed, or it could have been', () => {
  assert.equal(text(ROOK, 'e1e5'), 'White sacrificed THE ROOOOK!');
  assert.equal(instead(ROOK, 'e1e5'), false, 'the explanation stays');
  assert.equal(text(ROOK, 'e1e5', { loss: 5.1, best: 'e1d1' }), null, 'a rook that is simply lost');
  assert.equal(text(ROOK, 'e1e5', { winAfter: 10 }), null, 'nothing matters in a lost position');
  assert.equal(text(ROOK, 'e1d1', { best: 'e1e5' }), 'White could have sacrificed THE ROOOOK!');
  assert.equal(text(ROOK, 'e1d1', { best: 'e1e2' }), null);
});

test('queens: a sacrifice, a gift, and a trade', () => {
  assert.match(text(QUEEN, 'e1e5'), /^Oh no, my queen!$/);
  const lost = { loss: 60, label: 'blunder', best: 'e1d1', reply: 'd6e5' };
  assert.equal(text(QUEEN, 'e1e5', lost), 'Ah, the Botez Gambit. Bold.');
  assert.equal(instead(QUEEN, 'e1e5', lost), true);
  assert.equal(text(QUEEN, 'e1e5', { ...lost, reply: 'g7g6' }), null, 'nobody takes it');
  const trade = '4q1k1/5ppp/8/8/8/8/3R1PPP/3Q2K1 w - - 0 30';
  assert.equal(text(trade, 'd1e1', { loss: 30, label: 'blunder', best: 'd2d8', reply: 'e8e1' }), 'Ah, the Botez Gambit. Bold.');
  assert.equal(text(trade.replace('3R1PPP', '5PPP').replace('3Q2K1', '3QR1K1'), 'd1e2', { loss: 30, label: 'blunder', best: 'e1e8', reply: 'e8e2' }), null, 'a queen for a queen');
});

test('no jokes about lost pieces in Antichess', () => {
  assert.equal(text(ROOK, 'e1e5', {}, Antichess), null);
  assert.equal(text(QUEEN, 'e1e5', { loss: 60, best: 'e1d1', reply: 'd6e5' }, Antichess), null);
});

test('en passant', () => {
  const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 30';
  assert.equal(text(fen, 'e5d6'), 'Holy hell! En passant!');
  assert.equal(instead(fen, 'e5d6'), true);
  assert.equal(instead(fen, 'e5d6', { label: 'mistake', loss: 15, best: 'e5e6' }), false, 'a mistake keeps its reason');
  assert.match(text(fen, 'e5e6'), /^En passant was possible/);
  assert.equal(instead(fen, 'e5e6'), false);
  assert.equal(text(fen.replace('d6', '-'), 'e5e6'), null);
});

test('promotions, a pawn mate, a stalemate and a missed mate', () => {
  const pawn = '8/4P1k1/8/8/8/8/8/4K3 w - - 0 60';
  assert.match(text(pawn, 'e7e8n'), /You chose horse/);
  assert.match(text(pawn, 'e7e8b'), /showing off/);
  assert.equal(instead(pawn, 'e7e8n', { label: 'blunder', loss: 40, best: 'e7e8q' }), false);
  assert.equal(text(pawn, 'e7e8q'), null);

  assert.match(text('7k/7p/5KP1/8/8/1B6/8/8 w - - 0 60', 'g6g7'), /^Checkmated by a pawn/);
  assert.equal(text('6k1/8/6K1/8/8/8/8/R7 w - - 0 60', 'a1a8'), null);

  const stuck = '7k/8/5K1P/8/8/8/8/6Q1 w - - 0 60';
  assert.match(text(stuck, 'g1g6', { winBefore: 100, winAfter: 50, loss: 50, best: 'g1g7' }), /^Stalemate!/);
  assert.equal(text(stuck, 'g1g6', { winBefore: 50 }), null, 'nothing was thrown away');
  assert.equal(text(stuck, 'g1a1', { bestScore: { mate: 1 }, best: 'g1g7' }), "Qg7# was mate in 1. We won't tell anyone.");
});

test('rare checkmates', () => {
  const enPassant = 'R7/4k3/2K5/3pP3/8/7B/8/5R2 w - d6 0 40';
  assert.equal(text(enPassant, 'e5d6'), 'You can retire now.');
  assert.equal(instead(enPassant, 'e5d6'), true);
  const castling = '5k2/3P3R/8/8/2B5/8/8/4K2R w K - 0 40';
  assert.equal(text(castling, 'e1g1'), 'Checkmate by castling. Frame this game.');
  assert.equal(instead(castling, 'e1g1'), true);
  assert.equal(text(castling, 'h1f1'), null, 'the same checkmate without castling');
});

test('a third queen', () => {
  const fen = '8/P7/8/7k/8/8/1Q6/KQ6 w - - 0 60';
  assert.equal(text(fen, 'a7a8q'), 'Three queens? Just checkmate already!');
  assert.equal(instead(fen, 'a7a8q'), false);
  assert.equal(text(fen.replace('/KQ6', '/K7'), 'a7a8q'), null, 'only the second one');
});

test('the Bongcloud is only a king walk on move 2', () => {
  const start = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  assert.match(text(start, 'e1e2'), /^The Bongcloud/);
  assert.equal(text(start.replace(/2$/, '3'), 'e1e2'), null);
  assert.equal(text(start, 'g1f3'), null);
});

test('blunder for blunder', () => {
  const both = { loss: 30, opponentLoss: 30, label: 'miss', best: 'e1d1' };
  assert.match(text(ROOK, 'e1a1', both), /Balance is restored/);
  assert.equal(text(ROOK, 'e1a1', { ...both, opponentLoss: 0 }), null);
});

test('the moment after a blunder that threw away a win', () => {
  const answer = { winBefore: 62.5, winAfter: 62.5, opponentLoss: 37.5 };   // 75 -> 37.5 for Black
  assert.equal(text(ROOK, 'e1d1', answer), 'In that moment Black knew: they f***ed up.');
  assert.equal(instead(ROOK, 'e1d1', answer), false);
  assert.equal(text(ROOK, 'e1d1', { ...answer, opponentLoss: 37 }), null, 'Black was not winning before');
  assert.equal(text(ROOK, 'e1d1', { ...answer, winBefore: 62, opponentLoss: 40 }), null, 'Black is still fine');
  assert.equal(text(ROOK, 'e1d1', { ...answer, best: 'e1e2' }), null, 'White did not find the answer');
});

test('a win on time in a bad position', () => {
  const end = (whiteAfter, game) => {
    const last = played(ROOK, 'e1e5', { whiteAfter });   // would be a rook sacrifice
    return jokesFor([last], game).get(last).text;
  };
  const [white, black] = [{ wonOnTime: true, result: '1-0' }, { wonOnTime: true, result: '0-1' }];
  assert.equal(end({ cp: -200 }, white), 'Not even close!');
  assert.equal(end({ mate: -3 }, white), 'Not even close!');
  assert.equal(end({ cp: 200 }, black), 'Not even close!');
  for (const [score, game] of [[{ cp: -199 }, white], [{ cp: -500 }, black], [{ mate: 3 }, white], [{ cp: -500 }, { wonOnTime: false, result: '1-0' }]]) {
    assert.equal(end(score, game), 'White sacrificed THE ROOOOK!');
  }
});

test('a king that takes the checking pawn, and one that walked too far', () => {
  const child = '4k3/8/8/3p4/4K3/8/8/8 w - - 0 40';
  assert.match(text(child, 'e4d5'), /^Officer, I drop-kicked that child/);
  assert.equal(instead(child, 'e4d5'), true);
  assert.equal(instead(child, 'e4d5', { label: 'mistake', loss: 15, best: 'e4d4' }), false);
  assert.equal(text('4k3/8/8/4p3/4K3/8/8/8 w - - 0 40', 'e4e5'), null, 'that pawn gave no check');

  assert.equal(text('8/8/8/8/k1K5/8/8/7R w - - 0 60', 'h1a1'), 'You want to be a hero? Then DIE like one!');
  assert.equal(text('8/8/8/8/K1k5/8/8/7r b - - 0 60', 'h1a1'), null, 'White on its own half');
  assert.equal(text('8/8/8/K1k5/8/8/8/7r b - - 0 60', 'h1a1'), 'You want to be a hero? Then DIE like one!');
});

test('a comeback and a flawless win, for both sides', () => {
  const games = { w: ['6k1/8/6K1/8/8/8/8/R7 w - - 0 60', 'a1a8', 1], b: ['r7/8/8/8/8/6k1/8/6K1 b - - 0 60', 'a8a1', -1] };
  for (const [color, [fen, mate, sign]] of Object.entries(games)) {
    const joke = (count, facts, worst) => {
      const other = color === 'w' ? 'b' : 'w';
      const earlier = Array.from({ length: count }, (_, i) => [
        { ...played(fen, mate), after: new Chess(fen), whiteAfter: worst, label: 'best', ...(i === 3 ? facts : {}) },
        { ...played(fen, mate), after: new Chess(fen), move: { color: other, flags: 'n' }, whiteAfter: worst, label: 'blunder' },
      ]).flat();
      const last = played(fen, mate, { whiteAfter: { mate: 0 } });
      return jokesFor([...earlier, last]).get(last)?.text ?? null;
    };
    assert.equal(joke(19, {}, { cp: 0 }), 'If you wish to defeat me, train for another 100 years.', color);
    assert.equal(joke(18, {}, { cp: 0 }), null, 'too short');
    assert.equal(joke(19, { label: 'inaccuracy' }, { cp: 0 }), null, 'not flawless');
    assert.equal(joke(5, {}, { cp: -500 * sign }), 'Technoblade never dies!', color);
    assert.equal(joke(5, {}, { mate: -4 * sign }), 'Technoblade never dies!', color);
    assert.equal(joke(5, {}, { cp: 500 * sign }), null, 'was winning all along');
  }
});

test('six captures in a row, three by each player', () => {
  const takes = (count, Board) => {
    const quiet = played(ROOK, 'e1d1');
    const row = Array.from({ length: count }, () => {
      const m = played(ROOK, 'e1d1', {}, Board);
      return { ...m, move: { ...m.move, captured: 'p' } };
    });
    const jokes = jokesFor([quiet, ...row, quiet]);
    return [...jokes].map(([m, joke]) => [row.indexOf(m) + 1, joke.text, joke.instead]);
  };
  assert.deepEqual(takes(6), [[6, 'Violence is the only universal language.', false]]);
  assert.deepEqual(takes(8), [[6, 'Violence is the only universal language.', false]]);
  assert.deepEqual(takes(5), []);
  assert.deepEqual(takes(6, Antichess), [], 'captures are compulsory there');
});

test('each joke is told once per game, and a move gets one at most', () => {
  const [a, b] = [played(ROOK, 'e1e5'), played(ROOK, 'e1e5')];
  const jokes = jokesFor([a, b]);
  assert.equal(jokes.size, 1);
  assert.ok(jokes.has(a));
});

test('real reviews: the jokes fit and leave labels and explanations alone', async () => {
  const game = await reviewGame({ moves: 'e4 e5 Ke2 d5 exd5 c5 dxc6 Qxd2+ Bxd2'.split(' ') });
  const texts = [...jokesFor(game.moves)].map(([m, joke]) => `${m.move.san}: ${joke.text}`);
  assert.deepEqual(texts, ['Ke2: The Bongcloud. The engine needs a moment.', 'dxc6: Holy hell! En passant!', 'Qxd2+: Ah, the Botez Gambit. Bold.']);
  assert.match(game.moves[2].text, /^Ke2 /);

  const atomic = await reviewGame({ variant: 'atomic', moves: 'e4 e5 Qh5 Nc6 Qxf7#'.split(' ') });
  assert.equal(jokesFor(atomic.moves).get(atomic.moves.at(-1)).text, 'The king blew up. Blood for the blood god!');

  for (const saved of Object.values(famous)) {
    const { moves } = reviewSaved(saved);
    const jokes = [...jokesFor(moves).values()].map(j => j.text);
    assert.equal(new Set(jokes).size, jokes.length);
    for (const joke of jokes) assert.doesNotMatch(joke, /undefined|null/);
  }
});
