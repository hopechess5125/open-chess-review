// Turns numbers and board facts into a move label.
import { Antichess, Atomic, Chess960, Crazyhouse, Horde, KingOfTheHill, RacingKings, wonBy } from './boards.js';
import { Chess } from '../vendor/chess.js';
import { VALUE, alreadyHanging, capturable, pieces, swing } from './tactics.js';

export const LABELS = {
  brilliant: { name: 'Brilliant', symbol: '!!', color: '#1fb5a8' },
  great: { name: 'Great', symbol: '!', color: '#4b86d8' },
  best: { name: 'Best', symbol: '★', color: '#6fa84a' },
  excellent: { name: 'Excellent', symbol: '✓', color: '#7fae5b' },
  good: { name: 'Good', symbol: '●', color: '#8fa885' },
  book: { name: 'Book', symbol: '≡', color: '#a98a68' },
  forced: { name: 'Forced', symbol: '→', color: '#8c93a0' },
  inaccuracy: { name: 'Inaccuracy', symbol: '?!', color: '#e6b53c' },
  mistake: { name: 'Mistake', symbol: '?', color: '#e8863a' },
  miss: { name: 'Miss', symbol: '✕', color: '#e0685c' },
  blunder: { name: 'Blunder', symbol: '??', color: '#d13b36' },
};

// Winning chances lost, in percent. Chess.com's published limits are 10 for a Mistake and 20 for a Blunder; these
// two agree better with the labels it really gives (measured in games of players rated around 1900).
export const BLUNDER = 25;
export const BANDS = [[2, 'excellent'], [5, 'good'], [8, 'inaccuracy'], [BLUNDER, 'mistake'], [Infinity, 'blunder']];

const NEARLY_BEST = 3;        // a Brilliant move may be this far from the best one
const ONLY_MOVE_GAP = 15;     // second-best move is at least this much worse
const NOT_LOSING = 35;        // a Brilliant move must leave at least these winning chances
const ALREADY_WON = 95;       // no Brilliant when already this far ahead, unless it forces checkmate
const FEW_PIECES = 4;         // a piece for a pawn is routine with this few pieces left (no kings, pawns)
const ALREADY_WINNING = 90;   // no Brilliant when an ordinary move also wins
const STILL_FINE = 40;        // a Great move does not leave the player losing
const CHANCE_GIVEN = 10;      // a Miss: the opponent's last move lost at least this much...
const CHANCE = 45;            // ...which gave the player an equal or winning position...
const CHANCE_LOST = 8;        // ...and the answer lost more than this
const BLUNDERED = 15;         // the opponent's last move lost at least this much
const REAL_CHOICE = 5;        // in Antichess, choosing between a few compulsory captures is not Great
const PUNISHING_GAP = 5;      // the best answer to a blunder beats the next move by this much
const COSTLY = 4;             // in Atomic and Crazyhouse giving up a knight or bishop is routine; this much is not
const HORDE_COST = 5;         // in Horde, Black often gives a piece, even a rook, for a few pawns
const CLEARLY_BETTER = 60;    // the only winning move: at least this good after it...
const WORSE = 35;             // ...and below this with any other move
const EVEN = [40, 60];        // winning chances of a balanced position
const BALANCE_GAP = 6;        // there, a quiet move this much better than the next one is Great
const RESCUE_GAP = 8;         // and so is saving an attacked piece, when it is this much better

/** Chess with the normal pieces and rules: the only kinds with known Chess.com labels to compare with. */
const isNormalChess = chess => chess.constructor === Chess || chess instanceof Chess960;

/**
 * The piece a move newly offers, worth clearly more than what it captured; null if none.
 * Leaving a piece under attack counts too, unless the player was in check: then there was
 * no choice, and a piece that was already hanging is not a sacrifice.
 * score = result of the move for the player who made it.
 */
export function sacrificed(before, after, move, score) {
  if (before instanceof Antichess) return null;   // giving pieces away is the whole idea
  // Pieces hang all the time in Racing Kings; giving one up only means something when it wins the race.
  if (before instanceof RacingKings && !(score.mate > 0)) return null;
  if (before instanceof Atomic) {
    const cost = move.exploded ? -swing(move) : capturable(after).find(t => t.square === move.to)?.gain ?? 0;
    return cost >= COSTLY ? { type: move.piece, square: move.to } : null;
  }
  const old = new Set(before.inCheck() ? alreadyHanging(before).map(t => t.square) : []);
  const offered = capturable(after).filter(t => t.type !== 'p' && (t.square === move.to || !old.has(t.square)));
  if (!offered.length) return null;
  // In King of the Hill and Racing Kings, a king that ignores a hanging piece because it wins the race gives that piece up.
  const race = (before instanceof KingOfTheHill || before instanceof RacingKings) && move.piece === 'k' && score.mate > 0;
  const taken = move.captured ? VALUE[move.captured] : 0;
  const least = before instanceof Horde ? HORDE_COST : before instanceof Crazyhouse ? COSTLY : 2;
  // Compare the pieces themselves: a knight for a pawn is a sacrifice even if another pawn comes back.
  if (move.captured === 'p' && pieces(after).filter(p => p.type !== 'p' && p.type !== 'k').length <= FEW_PIECES) return null;
  return offered.find(t => VALUE[t.type] - taken >= least && t.gain > taken && t.gain >= least
    // A quiet move that merely leaves another piece under attack is not an offer.
    && (t.square === move.to || move.captured || race)) || null;
}

/**
 * Why a best move is Great, or null. Chess.com does not publish its rule; this one is
 * fitted to games where its labels are known.
 *   'only'     - every other move is far worse, and it is not just an easy capture
 *   'punishes' - the best answer to a blunder
 *   'saves'    - the one move that keeps a clear advantage
 *   'balance'  - a quiet move that holds an even position clearly better than any other
 *   'rescues'  - the same, by moving an attacked piece to the right square
 */
export function greatReason(m) {
  if (!m.isBest || m.secondWin === null || m.winAfter < STILL_FINE || wonBy(m.after)) return null;
  if (m.before instanceof Antichess) return m.legalMoves >= REAL_CHOICE && m.winBefore - m.secondWin >= ONLY_MOVE_GAP ? 'only' : null;
  // Taking back is obvious, however bad the alternatives are.
  if (m.move.captured && m.previous?.captured && m.previous.to === m.move.to) return null;
  const gap = m.winBefore - m.secondWin;
  const even = isNormalChess(m.before) && m.winBefore >= EVEN[0] && m.winBefore <= EVEN[1];
  // So is moving an attacked piece to safety, unless the game is even and only one square is right.
  if (!m.move.captured && alreadyHanging(m.before).some(t => t.square === m.move.from)) {
    return even && gap >= RESCUE_GAP ? 'rescues' : null;
  }
  // Taking something loose is easy to see, even when nothing else is as good.
  const freeCapture = m.move.captured && capturable(m.before).some(t => t.square === m.move.to);
  if (!freeCapture && gap >= ONLY_MOVE_GAP) return 'only';
  if (!m.move.captured && m.opponentLoss >= BLUNDERED && gap >= PUNISHING_GAP) return 'punishes';
  if (m.winAfter >= CLEARLY_BETTER && m.secondWin < WORSE) return 'saves';
  if (!m.move.captured && even && gap >= BALANCE_GAP) return 'balance';
  return null;
}

/** Taking back exactly what was just taken, like a knight for a knight. */
const completesTrade = ({ move, previous }) => Boolean(move.captured && previous?.captured && previous.to === move.to
  && VALUE[move.captured] === VALUE[previous.captured]);

/**
 * m: {before, after, move, score, winBefore, winAfter, loss, secondWin, isBest, bestScore, inBook,
 *     legalMoves, opponentLoss, previous}
 */
export function classify(m) {
  if (m.inBook && m.loss <= BLUNDER) return 'book';   // a known way to lose a piece is still a Blunder
  if (m.legalMoves === 1) return 'forced';

  if (m.isBest || m.loss <= NEARLY_BEST) {
    const plainAlternative = m.secondWin ?? 0;
    if (!wonBy(m.after) && !m.move.promotion && !completesTrade(m) && (m.winBefore < ALREADY_WON || m.score.mate > 0) && m.winAfter >= NOT_LOSING && plainAlternative < ALREADY_WINNING
      && sacrificed(m.before, m.after, m.move, m.score)) return 'brilliant';

    if (greatReason(m)) return 'great';
  }
  // As good as the engine's own choice. A slower checkmate than possible also loses nothing, but is not the best move.
  if (m.isBest || (m.loss === 0 && m.bestScore.mate === undefined)) return 'best';
  if (m.opponentLoss >= CHANCE_GIVEN && m.winBefore >= CHANCE && m.loss > CHANCE_LOST) return 'miss';
  return BANDS.find(([limit]) => m.loss <= limit)[1];
}
