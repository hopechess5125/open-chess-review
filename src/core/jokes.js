// Jokes about what happened in a game. Each one has a rule that the board confirms, like the explanations.
import { Antichess, copy, wonBy } from './boards.js';
import { BLUNDER, sacrificed } from './classify.js';
import { SIDE, WEAK } from './explain.js';
import { negate } from './score.js';
import { capturable, other, pieces, uciMove } from './tactics.js';

const HARMLESS = 5;    // a sacrifice that costs at most this many points...
const LOST = 15;       // ...in a position that is not lost anyway
const WINNING = 75;    // a stalemate or a blunder from here on is a pity...
const IN_TROUBLE = 37.5;   // ...above all a blunder that ends here

const givingAway = m => m.before instanceof Antichess;   // there, losing pieces is the goal
const gaveUp = (m, type) => m.legalMoves > 1 && m.loss <= HARMLESS && m.winAfter >= LOST
  && sacrificed(m.before, m.after, m.move, m.score)?.type === type;

/** The engine's first choice as {move, after}, when something else was played; null otherwise. */
function missed(m) {
  if (m.isBest || !m.bestUci) return null;
  const after = copy(m.before);
  return { move: after.move(uciMove(m.bestUci)), after };
}

function missedRook(m) {
  if (m.winBefore < LOST) return false;
  const best = missed(m);
  return best !== null && sacrificed(m.before, best.after, best.move, m.bestScore)?.type === 'r';
}

function missedMate(m) {
  if (m.bestScore.mate !== 1) return false;
  const best = missed(m);
  return best !== null && wonBy(best.after) === 'Checkmate';
}

function lostQueen(m) {
  return !givingAway(m) && m.loss > BLUNDER && m.move.captured !== 'q' && m.reply?.captured === 'q'
    && capturable(m.after).some(t => t.type === 'q' && t.square === m.reply.to);
}

const checkmate = m => wonBy(m.after) === 'Checkmate';
const pawnMate = m => m.move.piece === 'p' && !m.move.promotion && checkmate(m);
const castled = move => /[kq]/.test(move.flags);

const queens = (chess, color) => pieces(chess).filter(p => p.type === 'q' && p.color === color).length;
const thirdQueen = m => !givingAway(m) && !wonBy(m.after) && queens(m.before, m.move.color) === 2 && queens(m.after, m.move.color) === 3;

/** The best answer to a blunder that turned a winning position into a bad one. */
function punished(m) {
  const theirs = 100 - m.winBefore;   // the opponent's winning chances after the blunder
  return m.isBest && theirs <= IN_TROUBLE && theirs + m.opponentLoss >= WINNING;
}

const enPassant = move => move.flags.includes('e');
const couldTakeEnPassant = m => m.before.fen().split(' ')[3] !== '-' && !enPassant(m.move)
  && m.before.moves({ verbose: true }).some(enPassant);

const bongcloud = ({ before, move, legalMoves }) => move.piece === 'k' && !move.captured && legalMoves > 1 && !before.inCheck()
  && before.moveNumber() === 2 && ['e1e2', 'e8e7'].includes(move.from + move.to);

/**
 * instead: true = the joke says it all and takes the place of the explanation; 'unless weak' = only when the
 * move was fine, because a weak move needs its reason. Without it the joke goes below the explanation.
 * The first one that fits a move is used.
 */
const JOKES = [
  { when: m => wonBy(m.after) === 'King blown up', instead: true, text: () => 'The king blew up. Blood for the blood god!' },
  { when: m => enPassant(m.move) && checkmate(m), instead: true, text: () => 'You can retire now.' },
  { when: m => castled(m.move) && checkmate(m), instead: true, text: () => 'Checkmate by castling. Frame this game.' },
  { when: pawnMate, instead: true, text: () => 'Checkmated by a pawn. Uninstalling is a valid reply.' },
  { when: m => !givingAway(m) && m.after.isStalemate() && m.winBefore >= WINNING, instead: true, text: () => 'Stalemate! Congratulations, you invented a draw.' },
  { when: missedMate, instead: true, text: m => `${m.bestSan} was mate in 1. We won't tell anyone.` },
  { when: bongcloud, instead: true, text: () => 'The Bongcloud. The engine needs a moment.' },
  { when: m => enPassant(m.move), instead: 'unless weak', text: () => 'Holy hell! En passant!' },
  { when: m => m.move.promotion === 'n', instead: 'unless weak', text: () => 'A queen was available. You chose horse.' },
  { when: m => m.move.promotion === 'b', instead: 'unless weak', text: () => 'A bishop?! Now you\'re just showing off.' },
  { when: lostQueen, instead: true, text: () => 'Ah, the Botez Gambit. Bold.' },
  { when: m => gaveUp(m, 'r'), text: m => `${SIDE[m.move.color]} sacrificed THE ROOOOK!` },
  { when: m => gaveUp(m, 'q'), text: () => 'Oh no, my queen!' },
  { when: thirdQueen, text: () => 'Three queens? Just checkmate already!' },
  { when: missedRook, text: m => `${SIDE[m.move.color]} could have sacrificed THE ROOOOK!` },
  { when: punished, text: m => `In that moment ${SIDE[other(m.move.color)]} knew: they f***ed up.` },
  { when: m => m.loss > BLUNDER && m.opponentLoss > BLUNDER, text: () => 'They blundered, you blundered. Balance is restored.' },
  { when: couldTakeEnPassant, text: () => 'En passant was possible. Declining it is a crime in most countries.' },
];

const BEHIND = -200;   // centipawns

/** Did the player who won on time have a bad position at the end? */
function luckyWin(last, { wonOnTime, result }) {
  if (!wonOnTime) return false;
  const { mate, cp } = result === '1-0' ? last.whiteAfter : negate(last.whiteAfter);
  return mate !== undefined ? mate < 0 : cp <= BEHIND;
}

/** The jokes for the moves of a reviewed game (game = what the site says about it): Map of move -> {text, instead}. Each joke is told once, and a move gets one at most. */
export function jokesFor(moves, game = {}) {
  const left = new Set(JOKES);
  const told = new Map();
  if (moves.length && luckyWin(moves.at(-1), game)) told.set(moves.at(-1), { text: 'Not even close!', instead: false });
  for (const m of moves) {
    if (told.has(m)) continue;
    const joke = [...left].find(j => j.when(m));
    if (!joke) continue;
    left.delete(joke);
    told.set(m, { text: joke.text(m), instead: joke.instead === true || (joke.instead === 'unless weak' && !WEAK.has(m.label)) });
  }
  return told;
}
