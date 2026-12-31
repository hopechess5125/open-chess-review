// Jokes about what happened in a game. Each one has a rule that the board confirms, like the explanations.
import { Antichess, copy, wonBy } from './boards.js';
import { BLUNDER, sacrificed } from './classify.js';
import { SIDE, WEAK } from './explain.js';
import { negate } from './score.js';
import { capturable, kingOf, other, ownRank, pieces, uciMove } from './tactics.js';

const HARMLESS = 5;    // a sacrifice that costs at most this many points...
const LOST = 15;       // ...in a position that is not lost anyway
const WINNING = 75;    // a stalemate or a blunder from here on is a pity...
const IN_TROUBLE = 37.5;   // ...above all a blunder that ends here
const BEHIND = -200;   // centipawns: a bad position...
const HOPELESS = -500; // ...and one that nobody wins any more
const LONG_GAME = 20;  // moves of one player
const VIOLENT = 6;     // captures in a row, half of them by each player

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

/** A king in check takes the pawn that attacks it. */
const dropKick = ({ before, move }) => move.piece === 'k' && move.captured === 'p' && before.inCheck()
  && before.attackers(move.from, other(move.color)).includes(move.to);

/** Checkmate of a king that crossed the middle of the board. */
function deadHero(m) {
  const loser = other(m.move.color);
  return checkmate(m) && ownRank(kingOf(m.after, loser), loser) > 4;
}

/** Checkmate by a player who was as good as lost earlier in the game. */
const comeback = (m, moves) => checkmate(m) && moves.slice(0, -1).some(({ whiteAfter }) => {
  const { mate, cp } = m.move.color === 'w' ? whiteAfter : negate(whiteAfter);
  return mate !== undefined ? mate < 0 : cp <= HOPELESS;
});

/** Checkmate by a player without a single weak move in a game of some length. */
function flawless(m, moves) {
  if (!checkmate(m)) return false;
  const own = moves.filter(x => x.move.color === m.move.color);
  return own.length >= LONG_GAME && !own.some(x => WEAK.has(x.label));
}

/** The last of several captures in a row. In Antichess they are compulsory. */
function violence(m, moves) {
  if (givingAway(m) || !m.move.captured) return false;
  const end = moves.indexOf(m) + 1;
  return end >= VIOLENT && moves.slice(end - VIOLENT, end).every(x => x.move.captured);
}

const enPassant = move => move.flags.includes('e');
const couldTakeEnPassant = m => m.before.fen().split(' ')[3] !== '-' && !enPassant(m.move)
  && m.before.moves({ verbose: true }).some(enPassant);

const bongcloud = ({ before, move, legalMoves }) => move.piece === 'k' && !move.captured && legalMoves > 1 && !before.inCheck()
  && before.moveNumber() === 2 && ['e1e2', 'e8e7'].includes(move.from + move.to);

/**
 * instead: true = the joke says it all and takes the place of the explanation; 'unless weak' = only when the
 * move was fine, because a weak move needs its reason. Without it the joke goes below the explanation.
 * when(m, moves): m = the move, moves = the whole game. The first one that fits a move is used.
 */
const JOKES = [
  { when: m => wonBy(m.after) === 'King blown up', instead: true, text: () => 'The king blew up. Blood for the blood god!' },
  { when: m => enPassant(m.move) && checkmate(m), instead: true, text: () => 'You can retire now.' },
  { when: m => castled(m.move) && checkmate(m), instead: true, text: () => 'Checkmate by castling. Frame this game.' },
  { when: pawnMate, instead: true, text: () => 'Checkmated by a pawn. Uninstalling is a valid reply.' },
  { when: deadHero, instead: true, text: () => 'You want to be a hero? Then DIE like one!' },
  { when: comeback, text: () => 'Technoblade never dies!' },
  { when: flawless, text: () => 'If you wish to defeat me, train for another 100 years.' },
  { when: dropKick, instead: 'unless weak', text: () => 'Officer, I drop-kicked that child in self-defense.' },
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
  { when: violence, text: () => 'Violence is the only universal language.' },
  { when: missedRook, text: m => `${SIDE[m.move.color]} could have sacrificed THE ROOOOK!` },
  { when: punished, text: m => `In that moment ${SIDE[other(m.move.color)]} knew: they f***ed up.` },
  { when: m => m.loss > BLUNDER && m.opponentLoss > BLUNDER, text: () => 'They blundered, you blundered. Balance is restored.' },
  { when: couldTakeEnPassant, text: () => 'En passant was possible. Declining it is a crime in most countries.' },
];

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
    const joke = [...left].find(j => j.when(m, moves));
    if (!joke) continue;
    left.delete(joke);
    told.set(m, { text: joke.text(m), instead: joke.instead === true || (joke.instead === 'unless weak' && !WEAK.has(m.label)) });
  }
  return told;
}
