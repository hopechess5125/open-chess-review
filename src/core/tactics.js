// Board facts used by the labels and the explanations. Pure rules, no engine.
import { Horde, copy } from './boards.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const other = c => (c === 'w' ? 'b' : 'w');
/** How engines write a move; Chess960 castling and Crazyhouse drops ("N@f7") have their own way. */
export const uciOf = m => m.uci ?? m.from + m.to + (m.promotion || '');
export const uciMove = uci => (uci[1] === '@' ? { drop: uci[0].toLowerCase(), to: uci.slice(2, 4) }
  : { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

const file = sq => sq.charCodeAt(0) - 97;
const rank = sq => +sq[1] - 1;
const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null);
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const RAYS = { r: STRAIGHT, b: DIAGONAL, q: [...STRAIGHT, ...DIAGONAL] };

export const pieces = chess => chess.board().flat().filter(Boolean);

/** Same position with the other side to move; null when that would be illegal. */
export function passTurn(chess) {
  if (chess.inCheck()) return null;
  const f = chess.fen().split(' ');
  f[1] = other(f[1]);
  f[3] = '-';
  return copy(chess, f.join(' '));
}

/** Pieces of the side to move that the opponent could already win if it were their turn. */
export function alreadyHanging(chess) {
  const f = chess.fen().split(' ');
  f[1] = other(f[1]);
  f[3] = '-';
  return capturable(copy(chess, f.join(' ')));
}

/** What a move takes off the board for the side playing it: {won, lost}, as piece types. */
export function changes(m) {
  if (m.exploded) {
    const of = mine => m.exploded.filter(p => (p.color === m.color) === mine).map(p => p.type);
    return { won: of(false), lost: of(true) };
  }
  return { won: [m.captured, m.promotion].filter(Boolean), lost: m.promotion ? ['p'] : [] };
}
const total = types => types.reduce((s, t) => s + VALUE[t], 0);
/** Points a move nets at once, before any reply. */
export const swing = m => total(changes(m).won) - total(changes(m).lost);

/** Plays the least valuable legal capture on a square; null (and no change) when there is none. */
function captureCheaply(chess, sq) {
  const us = chess.turn();
  const target = chess.get(sq);
  if (!target || target.color === us) return null;
  const attackers = chess.attackers(sq, us).map(from => ({ from, type: chess.get(from).type }))
    .sort((a, b) => VALUE[a.type] - VALUE[b.type]);
  for (const { from, type } of attackers) {
    const promotion = type === 'p' && /[18]$/.test(sq) ? 'q' : undefined;
    try { return chess.move({ from, to: sq, promotion }); } catch { /* pinned: try the next one */ }
  }
  return null;
}

/** Points the side to move nets by capturing on a square, with best recaptures. */
export function exchange(chess, sq) {
  const m = captureCheaply(chess, sq);
  if (!m) return 0;
  const net = swing(m) - exchange(chess, sq);
  chess.undo();
  return Math.max(0, net);
}

/** Pieces the side to move can win right now: [{square, type, gain}], biggest first. */
export function capturable(chess) {
  const squares = new Map();
  for (const m of chess.moves({ verbose: true, drops: false })) {
    // A king can only be "captured" when alreadyHanging() looks at a position with check.
    if (m.captured && m.captured !== 'k' && !m.flags.includes('e')) squares.set(m.to, m.captured);
  }
  return [...squares]
    .map(([square, type]) => ({ square, type, gain: exchange(chess, square) }))
    .filter(t => t.gain > 0)
    .sort((a, b) => b.gain - a.gain);
}

/** Would losing this piece to a piece of `attackerValue` hurt? */
function worthAttacking(chess, target, attackerValue) {
  if (target.type === 'k') return true;
  if (target.type === 'p') return false;
  return VALUE[target.type] > attackerValue || chess.attackers(target.square, other(target.color)).length === 0
    || chess.attackers(target.square, target.color).length === 0;
}

function between(a, mid, b) {
  const [df, dr] = [file(b) - file(a), rank(b) - rank(a)];
  const [mf, mr] = [file(mid) - file(a), rank(mid) - rank(a)];
  if (df * mr !== dr * mf) return false;
  return Math.abs(mf) <= Math.abs(df) && Math.abs(mr) <= Math.abs(dr) && mf * df >= 0 && mr * dr >= 0
    && !(mf === 0 && mr === 0) && mid !== b;
}

/**
 * Tactical motifs created by a move that was just played.
 * before/after are Chess objects, move is a chess.js verbose move.
 */
export function motifs(before, after, move) {
  const us = move.color;
  const them = other(us);
  const found = [];
  const mover = after.get(move.to);
  const moverSafe = exchange(after, move.to) === 0;
  const enemies = pieces(after).filter(p => p.color === them);
  const attackedByMover = enemies.filter(p => after.attackers(p.square, us).includes(move.to));

  if (moverSafe) {
    const targets = attackedByMover.filter(p => worthAttacking(after, p, VALUE[mover.type]))
      .sort((a, b) => VALUE[b.type] - VALUE[a.type]);
    if (targets.length >= 2) found.push({ kind: 'fork', targets: targets.slice(0, 3) });

    for (const [df, dr] of RAYS[mover.type] || []) {
      const seen = [];
      for (let i = 1; seen.length < 2; i++) {
        const sq = at(file(move.to) + df * i, rank(move.to) + dr * i);
        if (!sq) break;
        const p = after.get(sq);
        if (!p) continue;
        if (p.color === us) break;
        seen.push({ ...p, square: sq });
      }
      if (seen.length < 2) continue;
      const [front, back] = seen;
      if (front.type === 'p' || back.type === 'p') continue;
      const backLoose = VALUE[back.type] > VALUE[mover.type] || after.attackers(back.square, them).length === 0;
      if (back.type === 'k') found.push({ kind: 'pin', front, back });
      else if (VALUE[front.type] > VALUE[back.type] && VALUE[front.type] > VALUE[mover.type] && backLoose) {
        found.push({ kind: 'skewer', front, back });
      } else if (VALUE[back.type] > VALUE[front.type] && VALUE[back.type] > VALUE[mover.type]) {
        found.push({ kind: 'pin', front, back });
      }
    }
  }

  if (!/[kq]/.test(move.flags)) {
    for (const p of enemies) {
      const old = before.attackers(p.square, us);
      for (const from of after.attackers(p.square, us)) {
        if (from === move.to || old.includes(from) || !between(from, move.from, p.square)) continue;
        const slider = after.get(from);
        if (worthAttacking(after, p, VALUE[slider.type])) {
          found.push({ kind: 'discovered', target: p, slider: { ...slider, square: from } });
        }
      }
    }
  }
  return found;
}

/** Material from one side's view. */
export const balance = (chess, us) => {
  const board = pieces(chess).filter(p => p.type !== 'k').reduce((s, p) => s + (p.color === us ? 1 : -1) * VALUE[p.type], 0);
  if (!chess.pocket) return board;
  // In Crazyhouse a captured piece counts twice, lost by one side and in the hand of the other; count it once.
  return (board + total(chess.pocket(us)) - total(chess.pocket(other(us)))) / 2;
};

/**
 * What a line really wins or loses. Engine lines can stop in the middle of a
 * combination, so the result must hold over the last few moves AND fit the
 * engine's own evaluation; otherwise it is reported as no change.
 * score = evaluation of the line from our side.
 */
export function settledLine(start, line, us, score) {
  const length = Math.min(line.length, 8);
  const cuts = [length, length - 1, length - 2].filter(n => n >= Math.min(2, length) && n > 0);
  const results = cuts.map(n => playLine(start, line, us, n));
  const full = results[0];
  const none = { ...(full || { sans: [], mate: false }), net: 0, won: [], lost: [] };
  if (!full) return none;
  const smallest = results.reduce((a, b) => (Math.abs(b.net) < Math.abs(a.net) ? b : a));
  if (!smallest.net || !results.every(r => Math.sign(r.net) === Math.sign(smallest.net))) return none;
  // In Horde the evaluation says little about the count: 36 pawns against an army.
  if (score.cp !== undefined && !(start instanceof Horde)) {
    const gap = score.cp / 100 - (balance(start, us) + smallest.net);
    if (smallest.net > 0 ? gap < -1.5 : gap > 1.5) return none;
  }
  return { ...smallest, sans: full.sans };
}

/** Whether the side to move is free to do as it likes: not in check, nothing hanging, no checkmate coming. */
const unthreatened = chess => !chess.inCheck() && !alreadyHanging(chess).length
  && !passTurn(chess).moves().some(san => san.endsWith('#'));

/**
 * Whether a pawn that falls in a line was given up by choice, as in a gambit: under no threat, the
 * opponent leaves it to be taken, or does not take back a pawn that took it. (Not taking back a
 * piece is no gift: something must be wrong with it.) A pawn the line's first move takes for good counts as won.
 */
export function offersPawn(start, line, us) {
  const chess = copy(start);
  const offered = new Set();
  let previous = null;
  const first = uciMove(line[0]).to;
  if (chess.get(first)?.type === 'p' && !line.slice(1, 8).some((uci, i) => i % 2 === 0 && uciMove(uci).to === first)) return false;
  for (const uci of line.slice(0, 8)) {
    const move = uciMove(uci);
    const taken = previous?.color === us && previous.captured === 'p' ? previous.to : null;
    const theirs = chess.turn() !== us;
    const free = theirs && move.to !== previous?.to && unthreatened(chess);
    if (theirs && taken && move.to !== taken && (offered.has(taken) || (free && previous.piece === 'p' && exchange(chess, taken) >= 1))) return true;
    try { previous = chess.move(move); } catch { return false; }
    if (free) for (const t of capturable(chess)) if (t.type === 'p') offered.add(t.square);
  }
  return previous?.color === us && previous.captured === 'p' && offered.has(previous.to);
}

/**
 * Plays a line and reports what each side captured. An exchange still running when
 * the line stops is finished first, so the count is never taken mid-trade.
 */
export function playLine(start, line, us, maxPlies = 8) {
  const chess = copy(start);
  const sans = [];
  const won = [];
  const lost = [];
  let last = null;
  const push = m => {
    const [ours, theirs] = m.color === us ? [won, lost] : [lost, won];
    const { won: gained, lost: given } = changes(m);
    // A king only disappears when the game is over; that is not material.
    ours.push(...gained.filter(t => t !== 'k'));
    theirs.push(...given.filter(t => t !== 'k'));
    last = m;
  };
  for (const uci of line.slice(0, maxPlies)) {
    let m;
    try { m = chess.move(uciMove(uci)); } catch { break; }
    sans.push(m.san);
    push(m);
  }
  while (last?.captured && exchange(chess, last.to) > 0) {
    push(captureCheaply(chess, last.to));
  }
  return { net: total(won) - total(lost), won, lost, sans, mate: chess.isCheckmate() };
}

/**
 * The start of an engine line for showing to people: about `max` moves, but never
 * ending in the middle of a trade. Returns [{uci, san, fen, from, to}].
 */
export function shownLine(start, line, max) {
  const chess = copy(start);
  const shown = [];   // open = this move can still be taken back at a profit
  for (const uci of line) {
    if (shown.length >= max && !shown.at(-1).open) break;
    let m;
    try { m = chess.move(uciMove(uci)); } catch { break; }
    const open = !!m.captured && exchange(chess, m.to) > 0;
    shown.push({ uci, san: m.san, fen: chess.fen(), from: m.from, to: m.to, open });
  }
  // The engine's line ran out first: stop before the trade starts.
  while (shown.length > 1 && shown.at(-1).open) shown.pop();
  return shown;
}

/** Removes equal trades from both lists: what one side is really up. */
export function cancelTrades(won, lost) {
  const a = [...won].sort((x, y) => VALUE[y] - VALUE[x]);
  const b = [...lost];
  for (let i = 0; i < a.length;) {
    let j = b.indexOf(a[i]);
    if (j < 0) j = b.findIndex(t => VALUE[t] === VALUE[a[i]]);
    if (j < 0) { i++; continue; }
    a.splice(i, 1);
    b.splice(j, 1);
  }
  return { up: a, down: b.sort((x, y) => VALUE[y] - VALUE[x]) };
}

const dir = color => (color === 'w' ? 1 : -1);
/** Rank counted from the piece's own side, 1-8. */
export const ownRank = (sq, color) => (color === 'w' ? rank(sq) + 1 : 8 - rank(sq));

export function isPassedPawn(chess, sq, color) {
  for (let r = rank(sq) + dir(color); r >= 0 && r < 8; r += dir(color)) {
    for (let f = file(sq) - 1; f <= file(sq) + 1; f++) {
      const s = at(f, r);
      const p = s && chess.get(s);
      if (p && p.type === 'p' && p.color !== color) return false;
    }
  }
  return true;
}

/** 'open' (no pawns), 'half' (no own pawns) or null. */
export function fileState(chess, sq, color) {
  const pawns = pieces(chess).filter(p => p.type === 'p' && p.square[0] === sq[0]);
  if (!pawns.length) return 'open';
  return pawns.every(p => p.color !== color) ? 'half' : null;
}

/** A square on their side, guarded by our pawn, that no enemy pawn can ever attack. */
export function isOutpost(chess, sq, color) {
  const r = ownRank(sq, color);
  if (r < 4 || r > 6) return false;
  const guarded = chess.attackers(sq, color).some(s => chess.get(s).type === 'p');
  if (!guarded) return false;
  return !pieces(chess).some(p => p.type === 'p' && p.color !== color
    && Math.abs(file(p.square) - file(sq)) === 1 && ownRank(p.square, color) > r);
}

/** Horde: a square on White's side of the board that no white pawn can ever attack, even by capturing its way over. */
export const behindPawns = (chess, sq) => rank(sq) <= 3 && !pieces(chess).some(p => {
  const up = rank(sq) - rank(p.square);
  const across = Math.abs(file(sq) - file(p.square));
  return p.type === 'p' && p.color === 'w' && across <= up && (across > 0 || up > 1);
});

export const nonPawnMaterial = chess =>
  pieces(chess).filter(p => p.type !== 'p' && p.type !== 'k').reduce((s, p) => s + VALUE[p.type], 0);

export const isEndgame = chess => nonPawnMaterial(chess) <= 26;

export const kingSteps = (a, b) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));

export const kingOf = (chess, color) => pieces(chess).find(p => p.type === 'k' && p.color === color).square;

export const centreDistance = sq => Math.max(Math.abs(file(sq) - 3.5), Math.abs(rank(sq) - 3.5));

export const doubledPawns = (chess, color) => {
  const count = {};
  for (const p of pieces(chess)) if (p.type === 'p' && p.color === color) count[p.square[0]] = (count[p.square[0]] || 0) + 1;
  return Object.values(count).reduce((s, n) => s + n - 1, 0);
};

/** Pawns standing directly in front of a king that is still at home. */
export function kingShelter(chess, color) {
  const king = pieces(chess).find(p => p.type === 'k' && p.color === color);
  if (!king || ownRank(king.square, color) > 2) return null;
  let n = 0;
  for (let f = file(king.square) - 1; f <= file(king.square) + 1; f++) {
    for (const step of [1, 2]) {
      const s = at(f, rank(king.square) + step * dir(color));
      const p = s && chess.get(s);
      if (p && p.type === 'p' && p.color === color) n += step === 1 ? 2 : 1;
    }
  }
  return { n, square: king.square };
}
