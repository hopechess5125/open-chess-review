// Plain-English reasons from board facts and the engine's line. Templates only, no AI.
// A sentence is produced only when the board confirms it.
import {
  NAME, VALUE, cancelTrades, capturable, centreDistance, doubledPawns, exchange, fileState, isEndgame,
  isOutpost, isPassedPawn, kingShelter, motifs, other, ownRank, passTurn, pieces, settledLine, shownLine, uciMove,
} from './tactics.js';
import { greatReason } from './classify.js';
import { formatScore, negate } from './score.js';
import { Chess } from '../vendor/chess.js';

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

/** What a line wins for a side: "a rook for a bishop"; null when nothing. */
function gains(line) {
  if (line.net < 1) return null;
  const { up, down } = cancelTrades(line.won, line.lost);
  if (!up.length) return null;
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

/**
 * Why a move is strong, as a phrase that follows the move's name ("forks ...").
 * line = the engine's line starting with this move; score = result for the
 * mover; a mate score counts this move too.
 */
export function strengths(fen, uci, line, score, previous) {
  const before = new Chess(fen);
  const after = new Chess(fen);
  const move = after.move(uciMove(uci));
  const us = move.color;
  const them = other(us);

  if (after.isCheckmate()) return 'delivers checkmate';
  if (score.mate > 0) return `forces checkmate in ${score.mate}`;
  if (after.isStalemate()) return 'forces a draw by stalemate';
  if (move.promotion) return `promotes to a ${NAME[move.promotion]}`;

  const outcome = settledLine(fen, line, us, score);
  const profit = gains(outcome);
  const backAfter = exchange(after, move.to);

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
      ? `trades ${NAME[move.piece]}s` : `trades the ${NAME[move.piece]} for the ${NAME[move.captured]} on ${move.to}`;
  }

  // What was in danger before this move, and is it still?
  const threatened = passTurn(before) ? capturable(passTurn(before)) : [];
  const stillHanging = capturable(after);
  const saved = threatened.find(t => !stillHanging.some(h => h.square === (t.square === move.from ? move.to : t.square)));
  if (saved) {
    return saved.square === move.from
      ? `moves the ${NAME[move.piece]} out of danger` : `protects the ${piece(saved)}`;
  }
  if (before.inCheck()) return move.piece === 'k' ? 'steps out of check' : 'stops the check';

  const next = passTurn(after);
  if (next) {
    const mating = next.moves().find(s => s.endsWith('#'));
    if (mating) return `threatens checkmate with ${mating}`;
    const already = new Set(capturable(before).map(t => t.square));
    const threat = capturable(next).find(t => t.gain >= 2 && !already.has(t.square));
    if (threat) return `threatens to win the ${piece(threat)}`;
  }
  return positional(before, after, move) || (after.inCheck() ? 'gives check and forces a reply' : null);
}

function positional(before, after, move) {
  const { color: us, piece: type, from, to, flags } = move;
  const early = before.moveNumber() <= 12;
  if (/[kq]/.test(flags)) return 'castles, tucking the king away and bringing the rook into play';
  if (type === 'p') {
    if (isPassedPawn(after, to, us) && ownRank(to, us) >= 5) {
      return isPassedPawn(before, from, us) ? 'pushes the passed pawn closer to promotion' : 'creates a passed pawn';
    }
    if (early && /^[de][45]$/.test(to)) return 'claims space in the center';
    if (early && /^[cf][45]$/.test(to)) return 'puts pressure on the center';
  }
  if (type === 'n' && isOutpost(after, to, us)) return `plants the knight on ${to}, where no pawn can chase it away`;
  const home = us === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'];
  if ((type === 'n' || type === 'b') && before.moveNumber() <= 20 && home.includes(from) && ownRank(to, us) > 1) {
    return `develops the ${NAME[type]}`;
  }
  if (type === 'r') {
    if (ownRank(to, us) === 7 && ownRank(from, us) !== 7) return 'puts the rook on the seventh rank, where it attacks pawns from the side';
    if (from[0] !== to[0]) {
      const state = fileState(after, to, us);
      if (state === 'open') return `puts the rook on the open ${to[0]}-file`;
      if (state === 'half') return `puts the rook on the half-open ${to[0]}-file`;
    }
  }
  if (type === 'k' && isEndgame(after) && centreDistance(to) < centreDistance(from)) {
    return 'brings the king toward the center, where it is strong in the endgame';
  }
  return null;
}

const flaw = (cause, text) => (text ? { cause, text } : null);

/**
 * Why a move is weak: {cause, text}, or null when unclear. The text follows the
 * move's name; the cause is one of the keys of CAUSES in improve.js.
 */
export function weaknesses(m) {
  const { move, reply, afterLine, bestLine, bestScore, score } = m;
  const us = move.color;
  const them = other(us);
  const { before, after } = m;

  if (score.mate < 0 && !(bestScore.mate < 0)) {
    return flaw('reply', `allows a forced checkmate in ${-score.mate}${reply ? `, starting with ${reply.san}` : ''}`);
  }
  if (bestScore.mate > 0 && !(score.mate > 0)) {
    return flaw('chance', `lets a forced checkmate in ${bestScore.mate} slip away`);
  }

  const played = settledLine(m.fenBefore, [m.uci, ...afterLine], us, score);
  const ideal = settledLine(m.fenBefore, bestLine, us, bestScore);
  const costs = played.net < 0 && played.net - ideal.net <= -1;

  if (reply && costs) {
    const hit = capturable(after).find(t => t.square === reply.to);
    if (hit) return flaw('loose', hangingText(m, hit, them));
    const why = strengths(m.fenAfter, reply.from + reply.to + (reply.promotion || ''), afterLine, negate(score), move);
    if (why) {
      const proof = why.endsWith('by force') ? shownLine(m.fenAfter, afterLine, 5) : [];
      return flaw('reply', `allows ${reply.san}, which ${why}${proof.length > 2 ? `: ${proof.map(x => x.san).join(' ')}` : ''}`);
    }
    const { up, down } = cancelTrades(played.lost, played.won);
    if (up.length) {
      return flaw('reply', `loses ${describePieces(up)}${down.length ? ` for ${describePieces(down)}` : ''} after ${played.sans.slice(1, 5).join(' ')}`);
    }
  }
  if (move.captured && m.bestUci.slice(2, 4) === move.to) return flaw('chance', `captures on ${move.to} with the wrong piece`);
  if (ideal.net >= 1 && ideal.net > played.net) {
    const missed = gains(ideal);
    if (missed) return flaw('chance', `misses the chance to win ${missed}`);
  }
  return flaw('safety', positionalWeakness(before, after, move));
}

/** No clear flaw on the board: say what the opponent gets to do about it. */
function quietFlaw(m, swing) {
  const { reply, move } = m;
  if (!reply) return `gives ground: ${swing}`;
  const answer = strengths(m.fenAfter, reply.from + reply.to + (reply.promotion || ''), m.afterLine, negate(m.score), move);
  return answer
    ? `lets ${SIDE[other(move.color)]} answer with ${reply.san}, which ${answer} (${swing})`
    : `loses no material right away, but ${reply.san} is a good answer and ${swing}`;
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
  if (early && move.piece === 'q' && !move.captured && ownRank(move.from, us) === 1 && before.moveNumber() <= 6) {
    return 'brings the queen out early, where it can be chased around';
  }
  if (early && 'nb'.includes(move.piece) && ownRank(move.from, us) > 1 && ownRank(move.to, us) === 1) {
    return `moves the ${NAME[move.piece]} back home and loses time`;
  }
  if (early && 'nb'.includes(move.piece) && ownRank(move.from, us) > 1 && !move.captured) {
    return `moves the ${NAME[move.piece]} a second time while other pieces still need developing`;
  }
  if (doubledPawns(after, us) > doubledPawns(before, us)) return 'leaves doubled pawns behind';
  return null;
}

export const WEAK = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

/** One or two sentences for a reviewed move. */
export function explain(m) {
  const { san } = m.move;
  if (m.label === 'book') return `${san} is a known opening move${m.opening ? `: ${m.opening}` : ''}.`;
  if (m.label === 'forced') return `${san} was the only legal move.`;

  const played = m.score.mate > 0 ? { mate: m.score.mate + 1 } : m.score;
  const why = () => strengths(m.fenBefore, m.uci, [m.uci, ...m.afterLine], played, m.previous);
  if (m.label === 'brilliant') {
    const purpose = strengths(m.fenBefore, m.uci, [m.uci, ...m.afterLine], played, null);
    if (m.winAfter < 50) {
      return `${san} offers the ${piece(m.sacrifice)}, and it keeps ${SIDE[m.move.color]} in the game: safer moves are not clearly better.`;
    }
    const offer = `${san} offers the ${piece(m.sacrifice)}, and it works`;
    return purpose && !m.move.captured ? `${offer}: the move ${purpose}.` : `${offer}: the resulting position is worth more than the material.`;
  }

  const swing = `the evaluation goes from ${formatScore(m.whiteBefore)} to ${formatScore(m.whiteAfter)}`;
  const bestWhy = () => strengths(m.fenBefore, m.bestUci, m.bestLine, m.bestScore, m.previous);
  const bestLine = shownLine(m.fenBefore, m.bestLine, 4).map(x => x.san).join(' ');

  if (WEAK.has(m.label)) {
    const slip = m.label === 'miss' ? `${SIDE[other(m.move.color)]} had just slipped up. ` : '';
    const reason = bestWhy();
    const better = reason && reason !== why() ? `${m.bestSan} was stronger: it ${reason}.`
      : `${m.bestSan} was stronger, for example ${bestLine}.`;
    return `${slip}${san} ${m.flaw?.text ?? quietFlaw(m, swing)}. ${better}`;
  }

  const reason = why();
  const first = reason ? `${san} ${reason}.`
    : m.isBest ? `${san} is the engine's first choice. There is no immediate tactic; it keeps the position at ${formatScore(m.whiteAfter)}.`
      : `${san} is a sound move that keeps the position at ${formatScore(m.whiteAfter)}.`;
  if (m.label === 'great') {
    const opponent = SIDE[other(m.move.color)];
    return `${first} ${{
      only: 'Every other move was clearly worse.',
      punishes: `It is the best way to punish ${opponent}'s mistake.`,
      saves: 'It was the only move that kept the advantage.',
    }[greatReason(m)]}`;
  }
  if (m.isBest) return first;
  const bestReason = m.loss >= 1 ? bestWhy() : null;
  const better = bestReason !== reason ? bestReason : null;
  return better ? `${first} ${m.bestSan} was slightly better: it ${better}.` : first;
}
