// Plain-English reasons from board facts and the engine's line. Templates only, no AI.
// A sentence is produced only when the board confirms it.
import {
  NAME, VALUE, behindPawns, cancelTrades, capturable, centreDistance, changes, doubledPawns, exchange, fileState, isEndgame,
  isOutpost, isPassedPawn, kingOf, kingShelter, kingSteps, motifs, offersPawn, other, ownRank, passTurn, pieces, settledLine, shownLine, swing, uciMove, uciOf,
} from './tactics.js';
import { greatReason } from './classify.js';
import { formatScore, negate } from './score.js';
import { Antichess, Atomic, Chess960, Crazyhouse, Horde, KingOfTheHill, RacingKings, ThreeCheck, copy, lostBy, wonBy } from './boards.js';

export const SIDE = { w: 'White', b: 'Black' };
const poss = c => `${SIDE[c]}'s`;
const piece = p => `${NAME[p.type]} on ${p.square}`;
const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const COUNT = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** ['p','p','n'] -> "a knight and two pawns" */
export function describePieces(types) {
  const order = ['q', 'r', 'b', 'n', 'p'];
  return list(order.map(t => [t, types.filter(x => x === t).length]).filter(([, n]) => n)
    .map(([t, n]) => `${COUNT[n]} ${NAME[t]}${n > 1 ? 's' : ''}`));
}

/** What a line wins for a side: "a rook for a bishop"; null when nothing. outcome = the settled line. */
function gains(outcome, before, line, us) {
  if (outcome.net < 1) return null;
  const { up, down } = cancelTrades(outcome.won, outcome.lost);
  if (!up.length) return null;
  if (up.join() === 'p' && !down.length && offersPawn(before, line, us)) return null;   // a gambit, not a win
  return describePieces(up) + (down.length ? ` for ${describePieces(down)}` : '');
}

function motifText(f, them) {
  if (f.kind === 'fork') return `forks ${poss(them)} ${list(f.targets.map(piece))}`;
  if (f.kind === 'skewer') return `skewers ${poss(them)} ${piece(f.front)} against the ${piece(f.back)}`;
  if (f.kind === 'pin') return `pins ${poss(them)} ${piece(f.front)} to the ${NAME[f.back.type]}`;
  return f.target.type === 'k'
    ? `uncovers a check from the ${piece(f.slider)}`
    : `uncovers an attack from the ${piece(f.slider)} on the ${piece(f.target)}`;
}

const WINS = {
  Checkmate: 'delivers checkmate',
  'Third check': 'gives the third check and wins the game',
  'King in the center': 'brings the king to the center and wins the game',
  'King at the finish': 'brings the king to the eighth rank and wins the race',
  'Horde destroyed': 'takes the last white piece and wins the game',
  'King blown up': 'blows up the king and wins the game',
};
/** What a mate score promises: some variants have other ways to win. */
const goal = chess => (chess.variantWin ? 'a win' : 'checkmate');
const forced = chess => (chess.variantWin ? 'forced win' : 'forced checkmate');

/** The variant's own reason why a move is strong, before any other; null when there is none. */
function variantStrength(before, after, us) {
  if (before instanceof ThreeCheck && after.checksLeft(us) === 1 && before.checksLeft(us) === 2) {
    return 'gives the second check, so one more check wins the game';
  }
  const next = before.variantWin ? passTurn(after) : null;
  const piece = before instanceof KingOfTheHill || before instanceof RacingKings ? 'k' : undefined;   // only the king wins there
  const winning = next?.moves({ verbose: true, piece }).find(m => {
    next.move(uciMove(uciOf(m)));
    const won = next.variantWin();
    next.undo();
    return won;
  });
  if (!winning) return null;
  return before instanceof Atomic ? `threatens to blow up the king with ${bare(winning.san)}` : `threatens to win at once with ${winning.san}`;
}

const bare = san => san.replace(/[+#]$/, '');
const together = chess => { const [a, b] = pieces(chess).filter(p => p.type === 'k').map(p => p.square); return a && b && kingSteps(a, b) === 1; };

/** Atomic: what a capture destroys and costs, "a queen and a pawn for a knight". */
const blastOf = move => { const { won, lost } = changes(move); return `${describePieces(won)} for ${describePieces(lost)}`; };
const givesUp = move => { const { won, lost } = changes(move); return `gives up ${describePieces(lost)} to blow up ${describePieces(won)}`; };
const blastText = move => (swing(move) < 0
  ? `${givesUp(move)}, because the resulting position is worth more than the material` : `blows up ${blastOf(move)}`);

/** Atomic: the captures the side to move could make at a profit: [{san, uci, gain, move}], best first. */
function blasts(chess) {
  if (!chess) return [];
  return chess.moves({ verbose: true }).filter(m => m.captured).map(m => {
    const move = chess.move(uciMove(uciOf(m)));
    chess.undo();
    return { san: bare(m.san), uci: uciOf(m), gain: swing(move), move };
  }).filter(b => b.gain >= 1).sort((a, b) => b.gain - a.gain);
}
const KING_LOST = VALUE.k / 2;   // a blast worth more than this destroys the king

/** Atomic: how the line goes on against the king when the opponent takes the piece that just moved; null if it does not. */
function pointOfOffer(after, move, line) {
  if (!line[2]) return null;
  const chess = copy(after);
  const taken = chess.move(uciMove(line[1]));
  if (!taken.captured || taken.to !== move.to) return null;
  const next = copy(chess);
  const answer = next.move(uciMove(line[2]));
  const win = wonBy(next);
  const why = win ? WINS[win] : variantStrength(chess, next, move.color);
  return why && `after ${bare(taken.san)}, ${bare(answer.san)} ${why}`;
}

/**
 * Atomic has its own reasons: nothing can be recaptured, protecting a piece is pointless, and
 * a king is lost to an explosion next to it. So the reasons of normal chess are not used here.
 */
function atomicStrength(before, after, move, profit) {
  if (move.exploded) return blastText(move);
  const extra = profit ? `, winning ${profit}` : '';

  const kings = together(after);
  if (move.piece === 'k' && kings && !together(before)) return `brings the kings next to each other, where neither can be checked or blown up${extra}`;
  const danger = blasts(passTurn(before))[0];
  // A check only delays the threat.
  if (danger && !after.inCheck() && !blasts(after).some(b => b.gain >= Math.min(danger.gain, KING_LOST))) {
    if (danger.gain > KING_LOST) return `stops ${danger.san} from blowing up the king${extra}`;
    if (danger.gain >= 2) {
      return danger.move.exploded.some(p => p.square === move.from)
        ? `moves the ${NAME[move.piece]} out of reach of ${danger.san}${extra}`
        : `stops ${danger.san} from blowing up ${describePieces(changes(danger.move).won)}${extra}`;
    }
  }
  if (profit) return `wins ${profit} by force`;
  if (before.inCheck()) return move.piece === 'k' ? 'steps out of check' : 'stops the check';
  const next = passTurn(after);
  const mating = mateNow(next);
  if (mating) return `threatens checkmate with ${mating}`;
  const threat = blasts(next)[0];
  if (threat?.gain >= 2 && !blasts(before).some(b => b.gain >= threat.gain)) {
    return `threatens to blow up ${blastOf(threat.move)} with ${threat.san}`;
  }
  return positional(before, after, move) || (after.inCheck() ? 'gives check and forces a reply' : null);
}

/** Antichess: how many captures in a row the rules make a side play at the start of a line. */
function capturesInARow(board, line, color) {
  const chess = copy(board);
  let n = 0;
  for (const uci of line) {
    let m;
    try { m = chess.move(uciMove(uci)); } catch { break; }
    if (m.color !== color) continue;
    if (!m.captured) break;
    n++;
  }
  return n;
}

const times = n => (n === 2 ? 'twice' : `${n} times`);

/** Antichess: losing pieces is the goal and captures are compulsory, so no reason of normal chess applies. */
function antichessStrength(before, after, move, line, score) {
  const us = SIDE[move.color];
  const them = SIDE[other(move.color)];
  const end = lostBy(after);
  if (end) return `${end === 'All pieces gone' ? `takes ${them}'s last piece` : `leaves ${them} without a move`}, so ${them} wins`;

  const replies = after.moves({ verbose: true });
  const lastOne = replies.every(r => lostBy(playedOn(after, r)));
  if (lastOne) return `leaves ${them} no choice but to end the game, and ${us} wins`;
  const run = capturesInARow(after, line.slice(1), other(move.color));
  const chain = run > 1 ? `, and ${them} has to take ${times(run)} in a row` : '';
  if (score.mate > 0) return `forces a win in ${score.mate}${chain}`;
  if (move.promotion) return `promotes to a ${NAME[move.promotion]}`;

  if (replies[0].captured) {
    const targets = [...new Set(replies.map(r => r.to))];
    if (targets.length > 1) return `makes ${them} choose between ${COUNT[replies.length] ?? replies.length} captures${chain}`;
    const [{ captured, to, flags }] = replies;
    return `forces ${them} to take the ${NAME[captured]}${flags.includes('e') ? '' : ` on ${to}`}${run > 1 ? `, the first of ${run} captures in a row` : ''}`;
  }
  if (move.captured) return `takes the ${NAME[move.captured]} on ${move.to} and leaves ${them} nothing to take`;
  return null;
}

/** Antichess: {cause, text} for a weak move, or null. */
function antichessFlaw({ before, after, move, reply, afterLine, bestUci, score, bestScore }) {
  const us = SIDE[move.color];
  const run = reply ? capturesInARow(after, afterLine, move.color) : 0;
  const chain = run > 1 ? `, and ${us} has to take ${times(run)} in a row` : '';
  if (score.mate < 0 && !(bestScore.mate < 0)) {
    return flaw('reply', `allows a forced win in ${-score.mate}${reply ? `, starting with ${reply.san}` : ''}${chain}`);
  }
  if (bestScore.mate > 0 && !(score.mate > 0)) return flaw('chance', `lets a forced win in ${bestScore.mate} slip away`);
  if (chain) return flaw('reply', `allows ${reply.san}${chain}`);
  if (move.captured && before.moves().length > 1) return flaw('chance', 'picks the wrong capture');
  return null;
}

const RANKS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
const rankOf = sq => +sq[1];

/** Racing Kings: the squares on a higher rank that a side's king could step to if it were its turn. */
function stepsUp(chess, color) {
  const from = kingOf(chess, color);
  const mine = chess.turn() === color ? chess : passTurn(chess);
  return mine.moves({ piece: 'k' }).map(san => san.slice(-2)).filter(to => rankOf(to) > rankOf(from));
}

/** Racing Kings: how the race ended without a win for this side, or could still end; null while both kings are on their way. */
function finish(after, us) {
  if (after.variantDraw()) return 'brings the king to the eighth rank as well, so the race is a draw';
  if (after.variantLoss()) return `does not bring the king to the eighth rank, so ${SIDE[other(us)]} wins the race`;
  if (after.arrived(us)) return `brings the king to the eighth rank, but ${poss(other(us))} king can still get there with the last move`;
  return null;
}

/** Racing Kings: what a move does for the race. */
function raceStrength(before, after, { color: us, piece: type, from, to }) {
  const them = other(us);
  if (type === 'k' && rankOf(to) > rankOf(from)) {
    const left = 8 - rankOf(to);
    return `moves the king up to the ${RANKS[rankOf(to)]} rank, ${left === 1 ? 'one step' : `${COUNT[left]} steps`} from the finish`;
  }
  const next = Math.min(8, rankOf(kingOf(after, them)) + 1);
  if (stepsUp(before, them).length && !stepsUp(after, them).length) {
    return `keeps ${poss(them)} king from reaching the ${RANKS[next]} rank`;
  }
  if (type !== 'k' && !stepsUp(before, us).length && stepsUp(after, us).length) return 'clears the way for the king to move up';
  return null;
}

/** Racing Kings: what a move spoils in the race. */
function raceWeakness({ before, after, move: { color: us, piece: type, from, to }, reply, bestUci }) {
  const them = other(us);
  if (before.canStillDraw()) return 'misses the last chance to bring the king to the eighth rank for a draw';
  if (reply?.piece === 'k' && rankOf(reply.to) > rankOf(reply.from)) {
    const where = `move up to the ${RANKS[rankOf(reply.to)]} rank with ${reply.san}`;
    if (!stepsUp(before, them).length) return `opens the way for ${poss(them)} king to ${where}`;
    // Only worth saying when the best move would have stopped it.
    const best = copy(before);
    best.move(uciMove(bestUci));
    if (!stepsUp(best, them).length) return `lets ${poss(them)} king ${where}`;
  }
  if (type === 'k' && rankOf(to) < rankOf(from)) return 'takes the king further from the finish';
  if (stepsUp(before, us).length && !stepsUp(after, us).length) return 'leaves the king without a way to move up';
  return null;
}

/** Horde: the white pawns that nothing protects. */
const alone = chess => pieces(chess).filter(p => p.type === 'p' && p.color === 'w' && !chess.attackers(p.square, 'w').length).map(p => p.square);

/** Horde: White has only pawns, and Black wants to get behind them. */
function hordeStrength(before, after, { color, piece: type, from, to }) {
  if (color === 'w') {
    const now = new Set(alone(after));
    const helped = alone(before).find(sq => sq !== from && after.get(sq)?.color === 'w' && !now.has(sq));
    return helped ? `protects the pawn on ${helped}` : null;
  }
  if (!'pk'.includes(type) && behindPawns(after, to) && !behindPawns(before, from) && exchange(after, to) === 0) {
    return `gets the ${NAME[type]} behind the pawns, where they can never attack it`;
  }
  return null;
}

/** Horde: what a white pawn move spoils. */
function hordeWeakness(before, after, move, line) {
  const chess = copy(after);
  for (const uci of line.slice(0, 3)) {
    const old = copy(chess);
    let m;
    try { m = chess.move(uciMove(uci)); } catch { break; }
    if (m.color === 'b' && hordeStrength(old, chess, m)) return `lets Black's ${NAME[m.piece]} reach ${m.to}, behind the pawns`;
  }
  const old = new Set(alone(before));
  const left = alone(after).find(sq => sq !== move.to && !old.has(sq) && sq[1] > '2');
  return left ? `leaves the pawn on ${left} without protection` : null;
}

/** A checkmate the side to move could play right now, "Q@h7#"; null when there is none. */
const mateNow = chess => chess?.moves().find(s => s.endsWith('#')) ?? null;

/** Crazyhouse: is this a check that no dropped piece can stand in the way of? */
function unblockable(chess) {
  const us = other(chess.turn());
  const king = kingOf(chess, chess.turn());
  const checkers = chess.attackers(king, us);
  return checkers.length > 1 || chess.get(checkers[0]).type === 'n' || kingSteps(checkers[0], king) === 1;
}

/** Crazyhouse: the opponent answers with a capture and soon drops a piece won that way. */
function givenAway({ after, afterLine, move, reply }) {
  if (!reply?.captured) return null;
  const them = other(move.color);
  const chess = copy(after);
  const held = new Set(chess.pocket(them));
  const sans = [];
  for (const uci of afterLine.slice(0, 5)) {
    let m;
    try { m = chess.move(uciMove(uci)); } catch { return null; }
    sans.push(m.san);
    if (m.drop && m.color === them && !held.has(m.piece)) {
      return `gives ${SIDE[them]} a ${NAME[m.piece]} to drop: ${sans.join(' ')}`;
    }
  }
  return null;
}

/** Atomic: why the opponent's capture became possible. */
function atomicFlaw({ before, move, reply }) {
  if (!reply.exploded || swing(reply) < 1) return null;
  const same = blasts(passTurn(before)).find(b => b.uci === uciOf(reply));
  if (same && same.gain >= swing(reply)) return `ignores the threat of ${bare(reply.san)}, which ${blastText(reply)}`;
  if (reply.exploded.some(p => p.square === move.to && p.color === move.color) && reply.to !== move.to) {
    return `puts the ${NAME[move.promotion ?? move.piece]} next to ${reply.to}, inside the explosion: ${bare(reply.san)} ${blastText(reply)}`;
  }
  return null;
}

/**
 * Why a move is strong, as a phrase that follows the move's name ("forks ...").
 * before = the board it is played on; line = the engine's line starting with this
 * move; score = result for the mover; a mate score counts this move too.
 */
export function strengths(before, uci, line, score, previous) {
  const after = copy(before);
  const move = after.move(uciMove(uci));
  const us = move.color;
  const them = other(us);
  if (before instanceof Antichess) return antichessStrength(before, after, move, line, score);

  const win = wonBy(after);
  if (win) return move.drop ? `drops a ${NAME[move.piece]} with checkmate` : WINS[win];
  const end = before instanceof RacingKings ? finish(after, us) : null;
  if (end) return end;
  if (score.mate > 0) return `forces ${goal(before)} in ${score.mate}`;
  if (after.isStalemate()) return 'forces a draw by stalemate';
  if (move.promotion && !move.exploded) return `promotes to a ${NAME[move.promotion]}`;

  const outcome = settledLine(before, line, us, score);
  const profit = gains(outcome, before, line, us);
  const backAfter = exchange(after, move.to);
  const special = variantStrength(before, after, us);
  if (special) return special + (profit ? `, winning ${profit}` : '');
  if (before instanceof Atomic) {
    const reason = atomicStrength(before, after, move, profit);
    const point = pointOfOffer(after, move, line);
    return point && !move.exploded ? `${reason ?? `offers the ${NAME[move.piece]}`}, and ${point}` : reason;
  }
  const drops = before instanceof Crazyhouse;
  // Pieces in hand make checkmate a danger at any time. A check only delays it.
  const danger = drops && !after.inCheck() ? mateNow(passTurn(before)) : null;
  if (danger && !mateNow(after)) return `stops the checkmate ${danger}${profit ? `, winning ${profit}` : ''}`;

  if (before instanceof Horde && us === 'b' && move.captured && hordeStrength(before, after, move)) {
    return `captures the ${NAME[move.captured]} on ${move.to} and gets behind the pawns, where they can never attack the ${NAME[move.piece]}`;
  }

  if (move.captured && previous?.captured && previous.to === move.to) {
    return `recaptures the ${NAME[move.captured]} on ${move.to}`;
  }
  if (move.captured && !move.flags.includes('e') && profit) {
    const net = VALUE[move.captured] - backAfter;
    if (net >= 1) {
      const loose = before.attackers(move.to, them).length === 0;
      return `captures ${loose ? 'the undefended ' : 'the '}${NAME[move.captured]} on ${move.to}`
        + (backAfter ? ' and comes out ahead in the exchange' : '');
    }
  }

  const tactics = motifs(before, after, move);
  if (tactics.length) {
    return motifText(tactics[0], them) + (profit ? `, winning ${profit}` : '');
  }
  if (profit) return `wins ${profit} by force`;
  if (move.captured) {
    const net = VALUE[move.captured] - backAfter;
    if (net < 0) {
      return `takes the ${NAME[move.captured]} on ${move.to} even though the ${NAME[move.piece]} can be recaptured, `
        + 'because the resulting position is worth more than the material';
    }
    if (net > 0 || !backAfter) return `captures the ${NAME[move.captured]} on ${move.to}`;
    return move.captured === move.piece
      ? `trades ${NAME[move.piece]}s${drops ? ', so both sides get one to drop' : ''}` : `trades the ${NAME[move.piece]} for the ${NAME[move.captured]} on ${move.to}`;
  }

  const race = before instanceof RacingKings ? raceStrength(before, after, move) : null;
  if (race) return race;

  // What was in danger before this move, and is it still?
  const threatened = passTurn(before) ? capturable(passTurn(before)) : [];
  const stillHanging = capturable(after);
  const saved = !(drops && after.inCheck()) && threatened.find(t => !stillHanging.some(h => h.square === (t.square === move.from ? move.to : t.square)));
  if (saved) {
    return saved.square === move.from
      ? `moves the ${NAME[move.piece]} out of danger` : `protects the ${piece(saved)}`;
  }
  if (before.inCheck()) return move.piece === 'k' ? 'steps out of check' : 'stops the check';

  const next = passTurn(after);
  if (next) {
    const mating = mateNow(next);
    if (mating) return `threatens checkmate with ${mating}`;
    const already = new Set(capturable(before).map(t => t.square));
    const threat = capturable(next).find(t => t.gain >= 2 && !already.has(t.square));
    if (threat) return `threatens to win the ${piece(threat)}`;
  }
  if (drops && after.inCheck() && unblockable(after)) return 'gives a check that no dropped piece can block';
  if (before instanceof ThreeCheck && after.inCheck()) return 'gives the first of three checks';
  return positional(before, after, move, line) || (after.inCheck() ? 'gives check and forces a reply' : null);
}

/** The center pawn push that a developing move makes possible, when the engine's line goes on with it. */
function preparedPush(before, after, move, line) {
  if (!line[2]) return null;
  const { from, to } = uciMove(line[2]);
  const pawn = from && after.get(from);
  if (pawn?.type !== 'p' || pawn.color !== move.color || from[0] !== to[0] || !/[de]/.test(to[0]) || ownRank(to, move.color) !== 4) return null;
  // The push needs the help only when the other side can take on that square.
  const contested = before.attackers(to, other(move.color)).length > 0;
  return contested && after.attackers(to, move.color).includes(move.to) ? to : null;
}

function positional(before, after, move, line = []) {
  const { color: us, piece: type, from, to, flags } = move;
  const atomic = before instanceof Atomic;
  const crazyhouse = before instanceof Crazyhouse;
  if (move.drop) {
    if (after.inCheck()) return null;
    if (kingSteps(to, kingOf(after, other(us))) <= 2) return `puts a ${NAME[type]} close to ${poss(other(us))} king`;
    return kingSteps(to, kingOf(after, us)) <= 2 ? `adds a ${NAME[type]} to the defense of the king` : null;
  }
  const horde = before instanceof Horde;
  if (before instanceof RacingKings) return null;   // no pawns, no castling: raceStrength has said it all
  const early = before.moveNumber() <= 12 && !horde;
  const special = horde ? hordeStrength(before, after, move) : null;
  if (special) return special;
  if (/[kq]/.test(flags)) return 'castles, tucking the king away and bringing the rook into play';
  if (type === 'p') {
    // Dropped pieces can stop any pawn and chase away any knight.
    if (!crazyhouse && isPassedPawn(after, to, us) && ownRank(to, us) >= 5) {
      return isPassedPawn(before, from, us) ? 'pushes the passed pawn closer to promotion' : 'creates a passed pawn';
    }
    if (early && /^[de][45]$/.test(to)) return 'claims space in the center';
    if (early && /^[cf][45]$/.test(to)) return 'puts pressure on the center';
  }
  if (type === 'n' && !crazyhouse && isOutpost(after, to, us)) return `plants the knight on ${to}, where no pawn can chase it away`;
  const home = us === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'];
  const fromHome = before instanceof Chess960 ? ownRank(from, us) === 1 : home.includes(from);
  if ((type === 'n' || type === 'b') && before.moveNumber() <= 20 && fromHome && ownRank(to, us) > 1) {
    const push = atomic ? null : preparedPush(before, after, move, line);
    return `develops the ${NAME[type]}${push ? ` and prepares ${push}` : ''}`;
  }
  if (type === 'r') {
    if (!atomic && ownRank(to, us) === 7 && ownRank(from, us) !== 7) return 'puts the rook on the seventh rank, where it attacks pawns from the side';
    if (from[0] !== to[0]) {
      const state = fileState(after, to, us);
      if (state === 'open') return `puts the rook on the open ${to[0]}-file`;
      if (state === 'half') return `puts the rook on the half-open ${to[0]}-file`;
    }
  }
  if (type === 'k' && before instanceof KingOfTheHill && isEndgame(after) && centreDistance(to) < centreDistance(from)) {
    return 'brings the king closer to the center, where it would win the game';
  }
  if (type === 'k' && !atomic && !crazyhouse && !horde && isEndgame(after) && centreDistance(to) < centreDistance(from)) {
    return 'brings the king toward the center, where it is strong in the endgame';
  }
  return null;
}

const playedOn = (chess, move) => { const next = copy(chess); next.move(uciMove(uciOf(move))); return next; };
const flaw = (cause, text) => (text ? { cause, text } : null);

/**
 * Why a move is weak: {cause, text}, or null when unclear. The text follows the
 * move's name; the cause is one of the keys of CAUSES in improve.js.
 */
export function weaknesses(m) {
  if (m.before instanceof Antichess) return antichessFlaw(m);
  const { move, reply, afterLine, bestLine, bestScore, score } = m;
  const us = move.color;
  const them = other(us);
  const { before, after } = m;

  if (score.mate < 0 && !(bestScore.mate < 0)) {
    const square = openedCenter(before, after, afterLine, them);
    if (square && square !== move.to) return flaw('loose', `stops guarding ${square}, so ${poss(them)} king can walk in and win`);
    const win = reply && (before instanceof Crazyhouse ? wonBy : chess => chess.variantWin?.())(playedOn(after, reply));
    if (win) return flaw('reply', `allows ${reply.san}, which ${reply.drop ? `drops a ${NAME[reply.piece]} with checkmate` : WINS[win]}`);
    return flaw('reply', `allows a ${forced(before)} in ${-score.mate}${reply ? `, starting with ${reply.san}` : ''}`);
  }
  if (bestScore.mate > 0 && !(score.mate > 0)) {
    return flaw('chance', `lets a ${forced(before)} in ${bestScore.mate} slip away`);
  }

  const danger = reply && !(bestScore.mate < 0) ? variantStrength(after, playedOn(after, reply), them) : null;
  if (danger) return flaw('reply', `allows ${reply.san}, which ${danger}`);

  const played = settledLine(m.before, [m.uci, ...afterLine], us, score);
  const ideal = settledLine(m.before, bestLine, us, bestScore);
  const costs = played.net < 0 && played.net - ideal.net <= -1;

  if (reply && costs) {
    const blast = before instanceof Atomic ? atomicFlaw(m) : null;
    if (blast) return flaw('reply', blast);
    const hit = !(before instanceof Atomic) && capturable(after).find(t => t.square === reply.to);
    if (hit) return flaw('loose', hangingText(m, hit, them));
    const why = strengths(m.after, uciOf(reply), afterLine, negate(score), move);
    if (why) {
      const proof = why.endsWith('by force') ? shownLine(m.after, afterLine, 5) : [];
      return flaw('reply', `allows ${reply.san}, which ${why}${proof.length > 2 ? `: ${proof.map(x => x.san).join(' ')}` : ''}`);
    }
    const { up, down } = cancelTrades(played.lost, played.won);
    if (up.length) {
      return flaw('reply', `loses ${describePieces(up)}${down.length ? ` for ${describePieces(down)}` : ''} after ${played.sans.slice(1, 5).join(' ')}`);
    }
  }
  const gift = before instanceof Crazyhouse ? givenAway(m) : null;
  if (gift) return flaw('reply', gift);
  if (move.captured && m.bestUci.slice(2, 4) === move.to) return flaw('chance', `captures on ${move.to} with the wrong piece`);
  if (ideal.net >= 1 && ideal.net > played.net) {
    const missed = gains(ideal, before, bestLine, us);
    if (missed) return flaw('chance', `misses the chance to win ${missed}`);
  }
  if (before instanceof RacingKings) return flaw('safety', raceWeakness(m));
  if (before instanceof Horde && us === 'w') return flaw('safety', hordeWeakness(before, after, move, afterLine));
  return flaw('safety', positionalWeakness(before, after, move));
}

/** King of the Hill: the center square a move stopped guarding, if the opponent's king then wins there. */
function openedCenter(before, after, line, them) {
  if (!(before instanceof KingOfTheHill)) return null;
  const chess = copy(after);
  for (const uci of line) {
    try { chess.move(uciMove(uci)); } catch { return null; }
    if (chess.variantWin()) break;
  }
  const square = chess.kingSquare(them);
  const guarded = board => board.attackers(square, other(them)).length > 0;
  return chess.variantWin() && chess.turn() !== them && guarded(before) && !guarded(after) ? square : null;
}

/** No clear flaw on the board: say what the opponent gets to do about it. */
function quietFlaw(m, swing) {
  const { reply, move } = m;
  if (!reply) return `gives ground: ${swing}`;
  const answer = strengths(m.after, uciOf(reply), m.afterLine, negate(m.score), move);
  return answer
    ? `lets ${SIDE[other(move.color)]} answer with ${reply.san}, which ${answer} (${swing})`
    : `${m.before instanceof Antichess ? 'does not lose at once' : 'loses no material right away'}, but ${reply.san} is a good answer and ${swing}`;
}

function hangingText(m, hit, them) {
  const { before, after, move, reply } = m;
  const us = move.color;
  const defended = after.attackers(hit.square, us).length > 0;
  const outcome = `${reply.san} wins ${defended ? 'material there' : 'it'}`;
  if (hit.square === move.to) {
    return defended
      ? `puts the ${NAME[hit.type]} on ${hit.square}, where ${SIDE[them]} can win material by capturing it with ${reply.san}`
      : `puts the ${NAME[hit.type]} on ${hit.square}, where nothing defends it and ${reply.san} simply takes it`;
  }
  const threats = passTurn(before) ? capturable(passTurn(before)) : [];
  if (threats.some(t => t.square === hit.square)) {
    return `ignores the threat to the ${piece(hit)}: ${outcome}`;
  }
  if (before.attackers(hit.square, us).includes(move.from)) {
    return `stops protecting the ${piece(hit)}: ${outcome}`;
  }
  return `leaves the ${piece(hit)} ${defended ? 'without enough protection' : 'undefended'}: ${outcome}`;
}

function positionalWeakness(before, after, move) {
  const us = move.color;
  const early = before.moveNumber() <= 12;
  const queensOn = pieces(after).filter(p => p.type === 'q').length > 0;
  const [was, now] = [kingShelter(before, us), kingShelter(after, us)];
  const castling = after.getCastlingRights(us);
  const oldCastling = before.getCastlingRights(us);
  if (!/[kq]/.test(move.flags) && move.piece === 'k' && (oldCastling.k || oldCastling.q)) return 'gives up the right to castle';
  if (move.piece === 'r' && oldCastling.k && !castling.k) return 'gives up castling on the kingside';
  if (move.piece === 'p' && queensOn && was && now && now.n < was.n && !/[de]/.test(was.square[0])) {
    return "loosens the pawns in front of the king";
  }
  if (early && move.piece !== 'p' && ['d', 'e'].some(f => {
    const [home, front] = us === 'w' ? [`${f}2`, `${f}3`] : [`${f}7`, `${f}6`];
    const p = after.get(home);
    return move.to === front && p?.type === 'p' && p.color === us;
  })) return 'blocks a central pawn and slows down development';
  // Pieces that jump out early to threaten the king are normal in Atomic.
  if (before instanceof Atomic || move.drop) return null;
  if (early && move.piece === 'q' && !move.captured && ownRank(move.from, us) === 1 && before.moveNumber() <= 6) {
    return 'brings the queen out early, where it can be chased around';
  }
  if (early && 'nb'.includes(move.piece) && ownRank(move.from, us) > 1 && ownRank(move.to, us) === 1) {
    return `moves the ${NAME[move.piece]} back home and loses time`;
  }
  if (early && 'nb'.includes(move.piece) && ownRank(move.from, us) > 1 && !move.captured) {
    return `moves the ${NAME[move.piece]} a second time while other pieces still need developing`;
  }
  if (!(before instanceof Crazyhouse || before instanceof Horde) && doubledPawns(after, us) > doubledPawns(before, us)) return 'leaves doubled pawns behind';
  return null;
}

export const WEAK = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

const LOST = 15;   // winning chances of a position that is as good as lost

/** One or two sentences for a reviewed move. */
export function explain(m) {
  const { san } = m.move;
  if (m.label === 'book') return `${san} is a known opening move${m.opening ? `: ${m.opening}` : ''}.`;
  if (m.label === 'forced') return `${san} was the only legal move.`;

  const played = m.score.mate > 0 ? { mate: m.score.mate + 1 } : m.score;
  const why = () => strengths(m.before, m.uci, [m.uci, ...m.afterLine], played, m.previous);
  if (m.label === 'brilliant') {
    const purpose = strengths(m.before, m.uci, [m.uci, ...m.afterLine], played, null);
    const offered = m.sacrifice.square === m.move.to || m.move.captured;
    const gives = m.move.exploded ? givesUp(m.move) : offered ? `offers the ${piece(m.sacrifice)}` : `leaves the ${piece(m.sacrifice)} to be taken`;
    if (m.winAfter < 50) {
      return `${san} ${gives}, and it keeps ${SIDE[m.move.color]} in the game: safer moves are not clearly better.`;
    }
    const offer = `${san} ${gives}, and it works`;
    return purpose && !m.move.captured ? `${offer}: the move ${purpose}.` : `${offer}: the resulting position is worth more than the material.`;
  }

  const swing = `the evaluation goes from ${formatScore(m.whiteBefore)} to ${formatScore(m.whiteAfter)}`;
  const bestWhy = () => strengths(m.before, m.bestUci, m.bestLine, m.bestScore, m.previous);
  const bestLine = shownLine(m.before, m.bestLine, 4).map(x => x.san).join(' ');

  if (WEAK.has(m.label)) {
    const slip = m.label === 'miss' ? `${SIDE[other(m.move.color)]} had just slipped up. ` : '';
    const reason = bestWhy();
    const better = reason && reason !== why() ? `${m.bestSan} was stronger: it ${reason}.`
      : `${m.bestSan} was stronger, for example ${bestLine}.`;
    return `${slip}${san} ${m.flaw?.text ?? quietFlaw(m, swing)}. ${better}`;
  }

  const reason = why();
  const first = reason ? `${san} ${reason}.`
    : m.winAfter < LOST ? `${san} ${m.loss === 0 ? 'is as good as any other move, but' : 'changes little:'} ${SIDE[m.move.color]} is already losing.`
    : m.isBest ? `${san} is the engine's first choice. There is no immediate tactic; it keeps the position at ${formatScore(m.whiteAfter)}.`
      : `${san} is a sound move that keeps the position at ${formatScore(m.whiteAfter)}.`;
  if (m.label === 'great') {
    const opponent = SIDE[other(m.move.color)];
    return `${first} ${{
      only: 'Every other move was clearly worse.',
      punishes: `It is the best way to punish ${opponent}'s mistake.`,
      saves: 'It was the only move that kept the advantage.',
      balance: 'No other move held the balance as well.',
      rescues: 'No other move kept the game as even.',
    }[greatReason(m)]}`;
  }
  if (m.isBest) return first;
  const bestReason = m.loss >= 1 ? bestWhy() : null;
  const better = bestReason !== reason ? bestReason : null;
  return better ? `${first} ${m.bestSan} was slightly better: it ${better}.` : first;
}
