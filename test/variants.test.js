import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../src/vendor/chess.js';
import { analysePositions } from '../src/core/engine.js';
import { reviewGame } from './helpers.js';
import { createWorker } from './node-worker.js';
import { checkEngines } from '../scripts/check-engines.mjs';
import { Antichess, Atomic, Chess960, Crazyhouse, Horde, KingOfTheHill, RacingKings, ThreeCheck, copy, lostBy, wonBy } from '../src/core/boards.js';
import { classify, sacrificed } from '../src/core/classify.js';
import { strengths, weaknesses } from '../src/core/explain.js';
import { finalPosition, replay } from '../src/core/review.js';
import { DEFAULT_LEVEL, SLOW_COMPUTER, VARIANTS, levelFor, levelsOf } from '../src/core/variants.js';
import { exchange, offersPawn, uciMove, uciOf } from '../src/core/tactics.js';

test('the bundled engines are the ones listed in engines/SHA256SUMS', () => assert.equal(checkEngines(), 4));

test('three-check counts checks, takes them back, and the third one wins', () => {
  const chess = new ThreeCheck();
  for (const san of ['e4', 'e5', 'Bc4', 'Nc6', 'Bxf7+']) chess.move(san);
  assert.equal(chess.fen().split(' ')[4], '2+3');
  assert.equal(copy(chess).fen(), chess.fen());
  chess.undo();
  assert.equal(chess.fen().split(' ')[4], '3+3');
  const last = new ThreeCheck('4k3/8/8/8/8/8/8/R3K3 w - - 1+3 0 1');
  last.move('Ra8+');
  assert.equal(wonBy(last), 'Third check');
  assert.deepEqual(finalPosition(last), { lines: [{ mate: 0, pv: [] }] });
  // Lichess writes the checks already given instead.
  assert.equal(new ThreeCheck('4k3/8/8/8/8/8/8/R3K3 w - - 0 1 +2+0').fen(), '4k3/8/8/8/8/8/8/R3K3 w - - 1+3 0 1');
});

test('a king in the center wins King of the Hill, and bare kings are no draw there', () => {
  const chess = new KingOfTheHill('4k3/8/8/8/8/4K3/8/8 w - - 0 1');
  assert.equal(finalPosition(chess), null);
  chess.move('Ke4');
  assert.equal(wonBy(chess), 'King in the center');
});

test('Chess960 castling: every way of writing it, and undo', () => {
  // King f1 with rooks b1 and g1: castling kingside swaps king and rook.
  const fen = '1r3kr1/p1pppppp/8/8/8/8/P1PPPPPP/1R3KR1 w GBgb - 0 1';
  const play = move => { const c = new Chess960(fen); const m = c.move(move); return [m.san, m.uci, c.fen()]; };
  const kingside = ['O-O', 'f1g1', '1r3kr1/p1pppppp/8/8/8/8/P1PPPPPP/1R3RK1 b gb - 1 1'];
  assert.deepEqual(play('O-O'), kingside);
  assert.deepEqual(play(uciMove('f1g1')), kingside);
  assert.deepEqual(play(uciMove('f1b1')), ['O-O-O', 'f1b1', '1r3kr1/p1pppppp/8/8/8/8/P1PPPPPP/2KR2R1 b gb - 1 1']);
  const chess = new Chess960(fen);
  chess.move('O-O');
  chess.undo();
  assert.equal(chess.fen(), fen);
  // A plain king step to the castling square is not castling.
  const step = new Chess960('4k3/8/8/8/8/8/8/5K1R w H - 0 1');
  assert.equal(step.move(uciMove('f1g1')).san, 'Kg1');
  // "KQkq" means the outermost rooks; losing one ends that right.
  assert.equal(new Chess960('1r3kr1/p1pppppp/8/8/8/8/P1PPPPPP/1R3KR1 w KQkq - 0 1').fen(), fen);
  const moved = new Chess960(fen);
  moved.move('Rxb8+');
  assert.equal(moved.fen().split(' ')[2], 'Gg');
});

test('explanations know how each variant is won', () => {
  const say = (board, uci, score) => strengths(board, uci, [uci], score);
  assert.equal(say(new ThreeCheck('4k3/8/8/8/8/8/8/R3K3 w - - 1+3 0 1'), 'a1a8', { mate: 1 }), 'gives the third check and wins the game');
  assert.match(say(new ThreeCheck('4k3/8/8/8/8/8/8/R3K3 w - - 2+3 0 1'), 'a1a8', { cp: 900 }), /^gives the second check, so one more/);
  assert.equal(say(new KingOfTheHill('7k/8/8/8/8/4K3/8/8 w - - 0 1'), 'e3e4', { mate: 1 }), 'brings the king to the center and wins the game');
  assert.match(say(new KingOfTheHill('7k/8/8/8/8/8/4K3/8 w - - 0 1'), 'e2e3', { cp: 900 }), /^threatens to win at once with K/);
  assert.equal(say(new KingOfTheHill('7k/8/8/8/8/8/4K3/8 w - - 0 1'), 'e2e3', { mate: 2 }), 'forces a win in 2');
});

test('Three-check is judged by its own engine', async () => {
  const review = await reviewGame({ variant: 'threeCheck', moves: 'e4 e5 Bc4 Nc6 Bxf7+ Kxf7 Qh5+ Ke7 Qxe5+'.split(' ') }, 10);
  assert.ok(review.moves[3].score.mate < 0 || review.moves[3].score.cp < -300);   // Black had to stop Bxf7+
  assert.equal(review.moves[6].text, 'Qh5+ forces a win in 2.');   // not "checkmate"
  assert.equal(wonBy(review.moves.at(-1).after), 'Third check');
  assert.match(review.moves.at(-1).text, /third check and wins/);
  assert.equal(review.opening, null);
});

test('King of the Hill is judged by its own engine', async () => {
  const review = await reviewGame({ variant: 'kingOfTheHill', moves: 'e4 a6 Ke2 a5 Ke3 a4 Kd4'.split(' ') }, 10);
  assert.ok(review.moves[5].score.mate < 0);   // nothing stopped the king
  assert.match(review.moves.at(-1).text, /king to the center and wins/);
});

test('Chess960 castling is recognised as the best move and costs nothing', async () => {
  const startFen = 'nrkbbqrn/pppppppp/8/8/8/8/PPPPPPPP/NRKBBQRN w KQkq - 0 1';
  const { boards } = replay({ variant: 'chess960', startFen, moves: ['e4'] });
  assert.equal(boards[0].fen().split(' ')[2], 'GBgb');
  // White castles next to a mating attack: king and rook land where the engine expects them.
  const review = await reviewGame({ variant: 'chess960', startFen: '4k3/pppppppp/8/8/8/8/PPPPPPPP/1R3KR1 w GB - 0 1', moves: ['O-O', 'a6'] }, 8);
  const castling = review.moves[0];
  assert.equal(castling.uci, 'f1g1');
  assert.equal(castling.after.get('g1').type, 'k');
  assert.ok(castling.loss < 5);
});

test('King of the Hill: winning the race while a rook hangs is Brilliant, in normal chess it is not', () => {
  const label = (Board, uci, score, secondWin) => {
    const before = new Board('4k3/8/8/8/8/1b6/3K3P/R2R4 w - - 0 1');   // the bishop attacks the rook on d1
    const after = copy(before);
    const move = after.move(uciMove(uci));
    return classify({ before, after, move, score, winBefore: 97, winAfter: 97, loss: 0, secondWin, isBest: true, legalMoves: 20, opponentLoss: 0, previous: null });
  };
  assert.equal(label(KingOfTheHill, 'd2e3', { mate: 2 }, 50), 'brilliant');
  assert.equal(label(KingOfTheHill, 'd2e3', { mate: 2 }, 95), 'best');      // everything wins
  assert.equal(label(KingOfTheHill, 'd2e3', { cp: 500 }, 50), 'great');     // no forced win
  assert.equal(label(Chess, 'd2e3', { mate: 2 }, 50), 'great');
});

test('variant losses are explained by what decided them', () => {
  const flaw = (before, uci, line) => {
    const after = copy(before);
    const move = after.move(uciMove(uci));
    const reply = copy(after).move(uciMove(line[0]));
    return weaknesses({ before, after, move, uci, reply, afterLine: line, bestLine: [], bestScore: { cp: 0 }, score: { mate: -1 } }).text;
  };
  const checks = new ThreeCheck('4k3/8/7q/8/8/8/P7/4K3 w - - 3+1 0 1');
  assert.equal(flaw(checks, 'a2a3', ['h6e6']), 'allows Qe6+, which gives the third check and wins the game');
  const hill = '8/8/8/8/8/4k3/8/K6R w - - 0 1';
  assert.equal(flaw(new KingOfTheHill(hill.replace('K6R', 'K3R3').replace('4k3/8/K', '3k4/8/K')), 'e1h1', ['d3e4']), "stops guarding e4, so Black's king can walk in and win");
  // A rook that lands on the square and is taken there did not stop guarding it.
  assert.equal(flaw(new KingOfTheHill('8/8/8/8/8/3k4/8/K3R3 w - - 0 1'), 'e1e4', ['d3e4']), 'allows Kxe4, which brings the king to the center and wins the game');
  assert.equal(flaw(new KingOfTheHill(hill), 'h1h2', ['e3d4']), 'allows Kd4, which brings the king to the center and wins the game');
});

test('Atomic: a capture blows up everything next to it except pawns, and undo brings it back', () => {
  const fen = 'rnbqkbnr/pppppppp/8/4N3/8/8/PPPPPPPP/RNBQKB1R w KQkq - 0 1';
  const chess = new Atomic(fen);
  const move = chess.move('Nxd7');
  assert.equal(wonBy(chess), 'King blown up');
  assert.equal(move.san, 'Nxd7#');
  assert.equal(chess.fen(), 'rn3bnr/ppp1pppp/8/8/8/8/PPPPPPPP/RNBQKB1R b KQ - 0 1');
  assert.deepEqual(chess.moves(), []);
  assert.deepEqual(finalPosition(chess), { lines: [{ mate: 0, pv: [] }] });
  assert.deepEqual(move.exploded.filter(p => p.color === 'b').map(p => p.type).sort(), ['b', 'k', 'p', 'q']);
  chess.undo();
  assert.equal(chess.fen(), fen);
});

test('Atomic: kings cannot capture, are safe next to each other, and never blow themselves up', () => {
  assert.ok(!new Atomic('7k/8/8/8/8/8/4p3/4K3 w - - 0 1').moves().includes('Kxe2'));
  assert.equal(new Atomic('8/8/8/8/8/8/r3k3/4K3 w - - 0 1').isCheck(), false);
  assert.equal(new Atomic('7k/8/8/8/8/8/r7/r3K3 w - - 0 1').isCheck(), true);
  assert.ok(!new Atomic('7k/8/8/8/8/8/3Rp3/4K3 w - - 0 1').moves().some(m => m.startsWith('Rxe2')));
  // Blowing up the king is allowed even in check.
  assert.ok(new Atomic('6nk/8/8/8/8/8/8/r3K1R1 w - - 0 1').moves().includes('Rxg8#'));
});

test('Atomic: material counts the whole explosion, and nothing is taken back', () => {
  // The knight takes a guarded pawn next to a rook: rook and pawn for a knight.
  const chess = new Atomic('7k/8/3p4/2p1r3/4N3/8/8/K7 w - - 0 1');
  assert.equal(exchange(chess, 'd6'), 5 + 1 - 3);
  assert.equal(exchange(chess, 'c5'), 0);
});

test('Atomic explanations talk about explosions', () => {
  const say = (fen, uci, score = { cp: 100 }) => strengths(new Atomic(fen), uci, [uci], score);
  assert.equal(say('7k/8/3p4/2p1r3/4N3/8/8/K7 w - - 0 1', 'e4d6'), 'blows up a rook and a pawn for a knight');
  assert.equal(say('rnbqkbnr/pppppppp/8/4N3/8/8/PPPPPPPP/RNBQKB1R w KQkq - 0 1', 'e5d7', { mate: 1 }), 'blows up the king and wins the game');
  assert.equal(say('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 1', 'f3e5'), 'threatens to blow up the king with Nxd7');
  assert.match(say('rnbqkbnr/pppp1ppp/4p3/6N1/8/8/PPPPPPPP/RNBQKB1R b KQkq - 0 1', 'f7f6'), /^stops Nxf7 from blowing up the king/);
  assert.match(say('8/8/8/8/8/4k3/8/3K3r w - - 0 1', 'd1d2'), /^brings the kings next to each other/);
});

test('Atomic: a move that offers a piece says what happens when it is taken', () => {
  const start = replay({ variant: 'atomic', moves: ['Nf3', 'f6', 'd4', 'd5'] }).boards.at(-1);
  const threat = 'threatens to blow up a rook, a knight and a pawn for a knight with Nxh7';
  assert.equal(strengths(start, 'f3g5', ['f3g5', 'f6g5', 'c1g5'], { cp: 100 }), `${threat}, and after fxg5, Bg5 threatens to blow up the king with Bxe7`);
  assert.equal(strengths(start, 'f3g5', ['f3g5', 'f6g5', 'c1g5', 'b8c6', 'g5e7'], { cp: 100 }).includes(threat), true);
  assert.equal(strengths(start, 'f3g5', ['f3g5', 'f6g5', 'b1a3'], { cp: 100 }), threat);   // the line shows no such point
  assert.equal(strengths(start, 'f3g5', ['f3g5'], { cp: 100 }), threat);
});

test('Atomic: only a costly sacrifice counts for Brilliant', () => {
  const offer = (fen, uci) => {
    const before = new Atomic(fen);
    const after = copy(before);
    const move = after.move(uciMove(uci));
    return sacrificed(before, after, move, { cp: 100 })?.type ?? null;
  };
  assert.equal(offer('7k/8/8/3p4/8/2B5/8/K7 w - - 0 1', 'c3b4'), null);
  assert.equal(offer('7k/8/8/3p4/8/1B6/8/K7 w - - 0 1', 'b3d5'), null);     // bishop for a pawn is routine
  assert.equal(offer('7k/8/8/3r4/8/1Q6/8/K7 w - - 0 1', 'b3d5'), 'q');      // queen for a rook is not
  assert.equal(offer('7k/8/3p4/8/8/8/8/K3Q3 w - - 0 1', 'e1e5'), 'q');      // offers the queen to a pawn
});

test('Atomic is judged by its own engine, and known opening moves are Book', async () => {
  const review = await reviewGame({ variant: 'atomic', moves: 'e3 e6 Qh5 a6 Qxf7#'.split(' ') }, 10);
  assert.equal(review.moves[0].label, 'book');
  assert.equal(review.moves[0].text, 'e3 is a known opening move.');
  assert.equal(review.moves[3].label, 'blunder');
  assert.equal(review.moves[3].flaw.text, 'allows Qxf7#, which blows up the king and wins the game');
  assert.equal(review.moves.at(-1).text, 'Qxf7# blows up the king and wins the game.');
});

test('Crazyhouse: captured pieces go to the hand, promoted ones as pawns, and undo gives them back', () => {
  const chess = new Crazyhouse();
  for (const san of ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3']) chess.move(san);
  assert.equal(chess.fen(), 'rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPP1PPP/R1BQKBNR[Pp] b KQkq - 1 3');
  const fen = chess.fen();
  const drop = chess.move('P@e4');
  assert.deepEqual([drop.san, drop.drop, uciOf(drop)], ['P@e4', true, 'P@e4']);
  assert.deepEqual([chess.pocket('w'), chess.pocket('b')], [['p'], []]);
  assert.equal(copy(chess).fen(), chess.fen());
  chess.undo();
  assert.equal(chess.fen(), fen);
  assert.equal(chess.move(uciMove('P@e4')).san, 'P@e4');

  const promoted = new Crazyhouse('1r5k/P7/8/8/8/8/8/K7[] w - - 0 1');
  promoted.move('a8=Q');
  assert.equal(promoted.fen().split(' ')[0], 'Qr5k/8/8/8/8/8/8/K7[]'.replace('Q', 'Q~'));
  promoted.move('Rxa8+');
  assert.deepEqual(promoted.pocket('b'), ['p']);
});

test('Crazyhouse: a drop can block a check, and pawns cannot be dropped on the last ranks', () => {
  const back = hand => new Crazyhouse(`R5k1/5ppp/8/8/8/8/8/K7[${hand}] b - - 0 1`);
  assert.equal(back('').isCheckmate(), true);
  assert.equal(back('n').isCheckmate(), false);
  assert.deepEqual(back('n').moves(), ['N@b8', 'N@c8', 'N@d8', 'N@e8', 'N@f8']);
  assert.equal(back('p').isCheckmate(), true);
});

test('Crazyhouse explanations know about drops', () => {
  const say = (fen, uci, score = { cp: 100 }) => strengths(new Crazyhouse(fen), uci, [uci], score);
  assert.equal(say('6rk/6pp/8/8/8/8/8/K7[N] w - - 0 1', 'N@f7', { mate: 1 }), 'drops a knight with checkmate');
  assert.equal(say('7k/8/8/8/8/8/8/K7[N] w - - 0 1', 'N@f7'), 'gives a check that no dropped piece can block');
  assert.equal(say('6k1/8/8/8/8/8/5PPP/6K1[Pr] w - - 0 1', 'g2g3'), 'stops the checkmate R@d1#'.replace('R@d1#', new Crazyhouse('6k1/8/8/8/8/8/5PPP/6K1[Pr] b - - 0 1').moves().find(m => m.endsWith('#'))));
  assert.equal(say('7k/8/2n5/4n3/8/5N2/8/K7[] w - - 0 1', 'f3e5'), 'trades knights, so both sides get one to drop');

  const flaw = (fen, uci, line, scores) => {
    const before = new Crazyhouse(fen);
    const after = copy(before);
    const move = after.move(uciMove(uci));
    const reply = copy(after).move(uciMove(line[0]));
    return weaknesses({ before, after, move, uci, reply, afterLine: line, bestLine: [], bestUci: 'a1a2', bestScore: { cp: 0 }, ...scores }).text;
  };
  assert.equal(flaw('k7/8/8/8/8/8/P5PP/6RK[n] w - - 0 1', 'a2a3', ['N@f2'], { score: { mate: -1 } }), 'allows N@f2#, which drops a knight with checkmate');
  assert.equal(flaw('k7/8/2n5/4n3/8/5N2/8/K5R1[] w - - 0 1', 'f3e5', ['c6e5', 'a1a2', 'N@f3'], { score: { cp: -200 } }), 'gives Black a knight to drop: Nxe5 Ka2 N@f3');
});

test('Crazyhouse: only a costly sacrifice counts for Brilliant', () => {
  const offer = (fen, uci) => {
    const before = new Crazyhouse(fen);
    const after = copy(before);
    return sacrificed(before, after, after.move(uciMove(uci)), { cp: 100 })?.type ?? null;
  };
  assert.equal(offer('6k1/8/8/8/8/8/8/K7[N] w - - 0 1', 'N@f7'), null);
  assert.equal(offer('6k1/8/8/8/8/8/8/K7[Q] w - - 0 1', 'Q@f7'), 'q');
});

test('Crazyhouse is judged by its own engine', async () => {
  const review = await reviewGame({ variant: 'crazyhouse', moves: 'e4 d5 exd5 Qxd5 Nc3 P@e4 Nxd5'.split(' ') }, 10);
  assert.equal(review.moves[5].label, 'blunder');
  assert.equal(review.moves[5].uci, 'P@e4');
  assert.match(review.moves[5].text, /^P@e4 .*queen on d5/);
  assert.deepEqual(review.moves.at(-1).after.pocket('w'), ['q', 'p']);
});

test('the same position gets the same result, whatever the engine looked at before', async () => {
  const { engine, options } = VARIANTS.crazyhouse;
  const { fens } = replay({ variant: 'crazyhouse', moves: 'e4 c5 Bc4 e6 a3 d5 exd5 exd5 Ba2 Nc6 h3 P@e5'.split(' ') });
  const jobs = fens.map((fen, index) => ({ fen, index }));
  const run = async order => {
    const results = [];
    await analysePositions(order, {
      depth: 9, workers: 1, options, createWorker: () => createWorker(engine), signal: new AbortController().signal,
      onResult: (i, r) => { results[i] = r; },
    });
    return results;
  };
  const [forward, backward] = await Promise.all([run(jobs), run([...jobs].reverse())]);
  assert.deepEqual(forward, backward);
});

test('Antichess: captures are compulsory, kings are ordinary, and whoever has no move wins', () => {
  assert.deepEqual(new Antichess('8/8/8/3p4/4P3/8/8/R3K2R w KQ - 0 1').moves(), ['exd5']);
  const kings = new Antichess('8/P7/8/8/8/8/8/K6k w - - 0 1');
  kings.move('a8=K');
  assert.equal(kings.fen(), 'K7/8/8/8/8/8/8/K6k b - - 0 1');
  assert.equal(copy(kings).fen(), kings.fen());        // two kings survive copying
  assert.equal(kings.isCheck(), false);
  kings.undo();
  assert.ok(kings.moves().includes('a8=K'));

  const last = new Antichess('8/8/8/3p4/4P3/8/8/8 w - - 0 1');
  last.move('exd5');
  assert.equal(wonBy(last), null);
  assert.equal(lostBy(last), 'All pieces gone');
  assert.deepEqual(finalPosition(last), { lines: [{ mate: 1, pv: [] }] });   // the player to move has won
  assert.equal(lostBy(new Antichess('8/8/8/8/p7/P7/8/8 w - - 0 1')), 'No moves left');
  assert.equal(lostBy(new Antichess()), null);
});

test('Antichess explanations talk about compulsory captures', () => {
  const say = (fen, line, score = { cp: 100 }) => strengths(new Antichess(fen), line[0], line, score);
  assert.equal(say('8/8/8/3p4/4P3/8/8/8 w - - 0 1', ['e4d5']), "takes Black's last piece, so Black wins");
  assert.equal(say('8/8/8/3p4/8/4P3/8/8 w - - 0 1', ['e3e4'], { mate: 1 }), 'leaves Black no choice but to end the game, and White wins');
  assert.equal(say('7n/8/8/3p4/8/4P3/8/N7 w - - 0 1', ['e3e4', 'd5e4']), 'forces Black to take the pawn on e4');
  assert.equal(say('7n/8/8/3p4/8/4P3/8/N7 w - - 0 1', ['e3e4', 'd5e4'], { mate: 7 }), 'forces a win in 7');
  const flaw = m => weaknesses({ before: new Antichess(), after: new Antichess(), move: { color: 'w' }, afterLine: [], ...m }).text;
  assert.equal(flaw({ score: { mate: -9 }, bestScore: { cp: 0 }, reply: { san: 'b5' } }), 'allows a forced win in 9, starting with b5');
  assert.equal(say('8/7p/6p1/8/8/8/4P2P/8 w - - 0 1', ['h2h4', 'h7h5', 'e2e4'], { mate: 5 }), 'forces a win in 5');
  assert.equal(say('7n/8/8/1p1p4/8/P3P3/8/N7 w - - 0 1', ['e3e4', 'd5e4', 'a3a4', 'b5a4']), 'forces Black to take the pawn on e4, the first of 2 captures in a row');
  assert.equal(flaw({ score: { cp: 0 }, bestScore: { mate: 4 } }), 'lets a forced win in 4 slip away');
});

test('Antichess is judged by its own engine, and has no Brilliant', async () => {
  const review = await reviewGame({ variant: 'antichess', moves: 'e3 b5 Bxb5 Bb7 Bxd7'.split(' ') }, 10);
  assert.equal(review.moves[2].label, 'forced');
  assert.equal(review.counts.w.brilliant + review.counts.b.brilliant, 0);
  assert.ok(review.moves.every(m => !/checkmate|undefended|recaptur|protect/.test(m.text)));
});

test('Horde: White has no king, first-rank pawns can move two squares, and Black wins by taking everything', () => {
  const chess = new Horde();
  assert.equal(chess.fen(), 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1');
  assert.equal(chess.isCheck(), false);
  assert.equal(finalPosition(chess), null);
  const first = new Horde('4k3/8/8/8/8/7p/8/P6P w - - 0 1');
  assert.deepEqual(first.moves(), ['a2', 'h2', 'a3']);     // h3 is taken
  first.move('a3');
  assert.equal(first.fen().split(' ')[3], '-');            // and it cannot be taken en passant
  const last = new Horde('4k3/8/8/8/8/8/r7/P7 b - - 0 1');
  last.move('Rxa1');
  assert.equal(wonBy(last), 'Horde destroyed');
  assert.equal(replay({ variant: 'horde', moves: ['e5'] }).moves[0].san, 'e5');
});

test('Horde explanations: getting behind the pawns, and pawns without protection', () => {
  const say = (fen, uci, score = { cp: 100 }) => strengths(new Horde(fen), uci, [uci], score);
  assert.equal(say('4k3/8/8/8/8/8/r7/P7 b - - 0 1', 'a2a1', { mate: 1 }), 'takes the last white piece and wins the game');
  assert.equal(say('4k2r/8/8/8/3PP3/3PP3/8/8 b - - 0 1', 'h8h1'), 'gets the rook behind the pawns, where they can never attack it');
  assert.equal(say('4k2r/8/8/8/3PP3/3PP3/8/7P b - - 0 1', 'h8h1'), 'captures the pawn on h1 and gets behind the pawns, where they can never attack the rook');
  // The pawn on e1 could still capture its way over to attack h4.
  assert.notEqual(say('4k2r/8/8/8/8/8/8/4P3 b - - 0 1', 'h8h4'), 'gets the rook behind the pawns, where they can never attack it');
  assert.equal(say('4k3/8/8/8/3P4/8/2P5/8 w - - 0 1', 'c2c3'), 'protects the pawn on d4');
  const flaw = (fen, uci, line) => {
    const before = new Horde(fen);
    const after = copy(before);
    const move = after.move(uciMove(uci));
    return weaknesses({ before, after, move, uci, reply: copy(after).move(uciMove(line[0])), afterLine: line, bestLine: [], bestUci: 'a1a2', bestScore: { cp: 0 }, score: { cp: -100 } }).text;
  };
  assert.equal(flaw('4k3/8/8/8/3P4/2P5/8/8 w - - 0 1', 'c3c4', ['e8e7']), 'leaves the pawn on d4 without protection');
  assert.equal(flaw('4k2r/8/8/8/8/P2PP2P/8/8 w - - 0 1', 'h3h4', ['h8g8', 'a3a4', 'g8g1']), "lets Black's rook reach g1, behind the pawns");
});

test('Horde: a piece for pawns is not Brilliant, a queen is', () => {
  const offer = (fen, uci) => {
    const before = new Horde(fen);
    const after = copy(before);
    return sacrificed(before, after, after.move(uciMove(uci)), { cp: 100 })?.type ?? null;
  };
  assert.equal(offer('rnbqkb1r/8/8/8/8/7P/6P1/PPPPPP2 b - - 0 1', 'h8h3'), null);
  assert.equal(offer('rnbrkb1q/8/8/8/8/7P/6P1/PPPPPP2 b - - 0 1', 'h8h3'), 'q');
});

test('Horde is judged by its own engine', async () => {
  const review = await reviewGame({ variant: 'horde', moves: 'e5 e6 d5 Qg5 hxg5'.split(' ') }, 8);
  assert.equal(review.moves[3].label, 'blunder');
  assert.match(review.moves[3].text, /queen on g5/);
});

test('Racing Kings: no checks, the eighth rank wins, and Black gets one last move to draw', () => {
  const chess = new RacingKings();
  assert.equal(chess.fen(), '8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1');
  assert.ok(!new RacingKings('8/8/8/8/8/k7/8/1R5K w - - 0 1').moves().includes('Ra1'));   // it would give check

  const play = (fen, ...moves) => { const c = new RacingKings(fen); for (const m of moves) c.move(m); return c; };
  assert.equal(wonBy(play('8/7K/8/8/k7/8/8/8 w - - 0 1', 'Kh8')), 'King at the finish');   // Black is too far away
  assert.equal(wonBy(play('8/k7/8/8/7K/8/8/8 b - - 0 1', 'Ka8')), 'King at the finish');   // White gets no last move

  const close = play('8/k6K/8/8/8/8/8/8 w - - 0 1', 'Kh8');
  assert.equal(finalPosition(close), null);                                                // not over yet
  const draw = copy(close);
  draw.move('Ka8');
  assert.deepEqual([wonBy(draw), lostBy(draw)], [null, null]);
  assert.deepEqual(finalPosition(draw), { lines: [{ cp: 0, pv: [] }] });
  close.move('Ka6');
  assert.deepEqual([wonBy(close), lostBy(close)], [null, 'King at the finish']);
  assert.deepEqual(finalPosition(close), { lines: [{ mate: 1, pv: [] }] });                // White, to move, has won
});

test('Racing Kings explanations follow the race', () => {
  const say = (fen, uci, score = { cp: 100 }) => strengths(new RacingKings(fen), uci, [uci], score);
  assert.equal(say('8/7K/8/8/k7/8/8/8 w - - 0 1', 'h7h8', { mate: 1 }), 'brings the king to the eighth rank and wins the race');
  assert.equal(say('8/k6K/8/8/8/8/8/8 w - - 0 1', 'h7h8', { cp: 0 }), "brings the king to the eighth rank, but Black's king can still get there with the last move");
  assert.equal(say('7K/k7/8/8/8/8/8/8 b - - 0 1', 'a7a8', { cp: 0 }), 'brings the king to the eighth rank as well, so the race is a draw');
  assert.equal(say('8/8/8/8/8/8/k6K/8 w - - 0 1', 'h2h3'), 'moves the king up to the third rank, five steps from the finish');
  assert.equal(say('8/8/8/8/k7/8/7K/7R w - - 0 1', 'h1g1'), null);
  assert.equal(say('8/8/8/8/k7/8/6RK/8 w - - 0 1', 'g2g5'), "keeps Black's king from reaching the fifth rank");

  const flaw = (fen, uci, reply, best, scores) => {
    const before = new RacingKings(fen);
    const after = copy(before);
    const move = after.move(uciMove(uci));
    return weaknesses({ before, after, move, uci, reply: reply && copy(after).move(uciMove(reply)), afterLine: reply ? [reply] : [], bestLine: [], bestUci: best, bestScore: { cp: 0 }, ...scores }).text;
  };
  const steps = '8/8/8/8/k7/8/6RK/8 w - - 0 1';
  assert.equal(flaw(steps, 'g2g1', 'a4a5', 'g2g5', { score: { cp: -300 } }), "lets Black's king move up to the fifth rank with Ka5");
  assert.equal(flaw('8/8/8/6R1/k7/8/7K/8 w - - 0 1', 'g5g1', 'a4a5', 'h2h3', { score: { cp: -300 } }), "opens the way for Black's king to move up to the fifth rank with Ka5");
  assert.equal(flaw('7K/k7/8/8/8/8/8/8 b - - 0 1', 'a7a6', null, 'a7a8', { score: { cp: -900 } }), 'misses the last chance to bring the king to the eighth rank for a draw');
});

test('Racing Kings: a sacrifice that wins the race can be Brilliant, leaving a piece while capturing is not', () => {
  const offer = (fen, uci, score) => {
    const before = new RacingKings(fen);
    const after = copy(before);
    return sacrificed(before, after, after.move(uciMove(uci)), score)?.type ?? null;
  };
  const fen = '8/8/6K1/8/b7/8/k7/3R4 w - - 0 1';   // the bishop attacks the rook
  assert.equal(offer(fen, 'g6g7', { mate: 2 }), 'r');
  assert.equal(offer(fen, 'g6g7', { cp: 300 }), null);
  assert.equal(offer('8/8/6K1/8/b7/7n/k7/3R3R w - - 0 1', 'h1h3', { cp: 300 }), null);
});

test('Racing Kings is judged by its own engine', async () => {
  const review = await reviewGame({ variant: 'racingKings', startFen: '8/7K/8/8/k7/8/8/7R w - - 0 1', moves: ['Rg1', 'Kb5', 'Kh8'] }, 8);
  assert.ok(review.moves[1].score.mate < 0);
  assert.equal(review.moves[2].text, 'Kh8 brings the king to the eighth rank and wins the race.');
});

test('a developing move that makes a center push possible says so', () => {
  const chess = replay({ moves: ['d4', 'd5', 'c3', 'e6', 'Nf3', 'Bd7'] }).boards.at(-1);
  const say = line => strengths(chess, line[0], line, { cp: 100 });
  assert.equal(say(['b1d2', 'g8f6', 'e2e4']), 'develops the knight and prepares e4');
  assert.equal(say(['b1d2', 'g8f6', 'g2g3']), 'develops the knight');
  assert.equal(say(['b1d2']), 'develops the knight');
  assert.equal(say(['b1a3', 'g8f6', 'e2e4']), 'develops the knight');   // it does not support e4
});

test('a pawn is won by force only when the opponent could not help it', () => {
  // From a real Three-check game: ...d5 and then ...Nf6 is a gambit.
  const gambit = ['e2e4', 'c7c6', 'g1f3', 'd7d5', 'e4d5', 'g8f6', 'b1c3', 'e7e5'];
  assert.equal(offersPawn(new ThreeCheck(), gambit, 'w'), true);
  assert.equal(strengths(new ThreeCheck(), 'e2e4', gambit, { cp: 170 }), 'claims space in the center');

  const attacked = new Chess('7k/1p6/8/8/8/8/6PP/4R1K1 w - - 0 1');   // nothing can protect b7
  const line = ['e1b1', 'h8g8', 'b1b7', 'g8f8', 'b7b8', 'f8e7', 'g1f2', 'e7e6'];
  assert.equal(offersPawn(attacked, line, 'w'), false);
  assert.equal(strengths(attacked, 'e1b1', line, { cp: 700 }), 'wins a pawn by force');

  // Not taking back a piece is no gift: here the g-pawn is pinned to the king.
  const pinned = new Chess('6k1/6p1/7p/8/8/4B3/6R1/6K1 w - - 0 1');
  assert.equal(offersPawn(pinned, ['e3h6', 'g8f7', 'h6g7', 'f7g8'], 'w'), false);
});

test('depth levels: variants with Fairy-Stockfish stop at Standard, only standard chess has Very deep', () => {
  const depths = v => levelsOf(VARIANTS[v]).map(l => l.id);
  assert.deepEqual(depths('standard'), [14, 18, 20, 22]);
  assert.deepEqual(depths('chess960'), [14, 18, 20]);
  for (const v of Object.keys(VARIANTS).filter(k => VARIANTS[k].engine.name === 'Fairy-Stockfish')) assert.deepEqual(depths(v), [14, 18], v);
  assert.equal(levelFor(VARIANTS.standard, DEFAULT_LEVEL).name, 'Standard');
  assert.equal(levelFor(VARIANTS.horde, 22).name, 'Standard');   // chosen for a standard game, then a variant is opened
  assert.equal(levelFor(VARIANTS.chess960, 22).name, 'Deep');
  assert.deepEqual([levelFor(VARIANTS.standard, 20)].map(l => [l.depth, l.critical.depth]), [[18, 22]]);
  assert.deepEqual([SLOW_COMPUTER.depth, SLOW_COMPUTER.critical.depth], [14, 18]);
});
