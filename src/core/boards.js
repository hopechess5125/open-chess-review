// Boards for the chess variants. Each one is a normal chess.js board with its own extra
// rule, so everything built on chess.js (lines, exchanges, legality, undo) works unchanged.
import { Chess } from '../vendor/chess.js';

const CENTER = new Set(['d4', 'e4', 'd5', 'e5']);
const CHECKS_TO_WIN = 3;
const IN_HAND = ['q', 'r', 'b', 'n', 'p'];
const NORMAL = 1;       // chess.js' own move flags
const KINGSIDE = 32;    // these two are also castling rights
const QUEENSIDE = 64;
const SIDES = [[KINGSIDE, 'k'], [QUEENSIDE, 'q']];
const index = sq => (8 - sq[1]) * 16 + 'abcdefgh'.indexOf(sq[0]);
const nameOf = i => 'abcdefgh'[i & 7] + (8 - (i >> 4));
const around = i => [-17, -16, -15, -1, 1, 15, 16, 17].map(step => i + step).filter(j => !(j & 0x88));
const asDrop = move => Object.assign(move, { drop: true, uci: `${move.piece.toUpperCase()}@${move.to}` });
const homeRow = color => (color === 'w' ? 112 : 0);

/** The same position on a board of the same kind; fen = another position for that kind of board. */
export const copy = (chess, fen = chess.fen()) => new chess.constructor(fen, { skipValidation: true });

/** How the last move won the game, or null when the game goes on or is drawn. */
export const wonBy = chess => chess.variantWin?.() ?? (chess.isCheckmate() ? 'Checkmate' : null);

/** How the last move lost the game (only possible in Antichess and Racing Kings), or null. */
export const lostBy = chess => chess.variantLoss?.() ?? null;

/** The first king to reach d4, e4, d5 or e5 wins. */
export class KingOfTheHill extends Chess {
  variantWin() { return ['w', 'b'].some(c => CENTER.has(this.kingSquare(c))) ? 'King in the center' : null; }

  kingSquare(color) { return nameOf(this._kings[color]); }

  isInsufficientMaterial() { return false; }   // a bare king can still walk to the center
}

/** The third check wins. The FEN has an extra field with the checks each side still needs: "3+2". */
export class ThreeCheck extends Chess {
  load(fen, options) {
    const fields = fen.split(/\s+/);
    const at = fields.findIndex((f, i) => i > 3 && f.includes('+'));
    let left = [CHECKS_TO_WIN, CHECKS_TO_WIN];
    if (at > 0) {
      const [text] = fields.splice(at, 1);
      const numbers = text.split('+').filter(Boolean).map(Number);
      // Lichess can also write the checks already given at the end: "+1+0".
      left = text.startsWith('+') ? numbers.map(n => CHECKS_TO_WIN - n) : numbers;
    }
    this._checksLeft = { w: left[0], b: left[1] };
    this._oldChecks = [];
    super.load(fields.join(' '), options);
  }

  fen(options) {
    const fields = super.fen(options).split(' ');
    fields.splice(4, 0, `${this._checksLeft.w}+${this._checksLeft.b}`);
    return fields.join(' ');
  }

  checksLeft(color) { return this._checksLeft[color]; }

  variantWin() { return Math.min(this._checksLeft.w, this._checksLeft.b) <= 0 ? 'Third check' : null; }

  isInsufficientMaterial() { return !this.board().flat().some(p => p && p.type !== 'k'); }   // any piece can give check

  _makeMove(move) {
    const us = this._turn;
    this._oldChecks.push(this._checksLeft);
    super._makeMove(move);
    if (this.isCheck()) this._checksLeft = { ...this._checksLeft, [us]: this._checksLeft[us] - 1 };
  }

  _undoMove() {
    if (this._oldChecks.length) this._checksLeft = this._oldChecks.pop();
    return super._undoMove();
  }
}

/**
 * Every capture explodes: the capturing piece, the captured one and all pieces next to them
 * disappear, except pawns. Losing the king that way loses the game. Moves that explode carry
 * `exploded`: [{type, color, square}], everything that disappeared.
 */
export class Atomic extends Chess {
  load(fen, options) {
    this._blasts = [];
    super.load(fen, options);
  }

  variantWin() { return Math.min(this._kings.w, this._kings.b) < 0 ? 'King blown up' : null; }

  /** Neither side can still win, by Lichess' rules. */
  isInsufficientMaterial() {
    const rest = this.board().flat().filter(p => p && p.type !== 'k');
    const [white, black] = ['w', 'b'].map(c => rest.filter(p => p.color === c));
    if (white.length && black.length) {
      // Only bishops that can never meet.
      return rest.every(p => p.type === 'b')
        && !white.some(w => black.some(b => this.squareColor(w.square) === this.squareColor(b.square)));
    }
    if (rest.some(p => p.type === 'q' || p.type === 'p')) return false;
    return rest.length < 2 || (rest.length === 2 && rest.every(p => p.type === 'n'));
  }

  move(move, options) {
    const made = super.move(move, options);
    const blast = this._blasts.at(-1);
    // A pawn that captures and promotes at once is still only a pawn lost.
    if (blast) made.exploded = blast.map(([i, { type, color }]) => ({ type: nameOf(i) === made.to ? made.piece : type, color, square: nameOf(i) }));
    if (blast) made.exploded.push({ type: made.captured, color: this._turn, square: made.to });
    return made;
  }

  _moves(options) { return this.variantWin() ? [] : super._moves(options); }

  /** A king cannot capture, so it attacks nothing, and next to it the other king is safe. */
  _attacked(color, square, verbose) {
    if (verbose) return super._attacked(color, square, true).filter(sq => index(sq) !== this._kings[color]);
    return !around(square).includes(this._kings[color]) && super._attacked(color, square);
  }

  /** Decides what is legal: a move may ignore a check when it blows up the other king, but never its own. */
  _isKingAttacked(color) {
    if (this._kings[color] < 0) return true;
    return this._kings[color === 'w' ? 'b' : 'w'] >= 0 && super._isKingAttacked(color);
  }

  _makeMove(move) {
    super._makeMove(move);
    if (!move.captured) { this._blasts.push(null); return; }
    const gone = [move.to, ...around(move.to).filter(i => this._board[i] && this._board[i].type !== 'p')];
    this._blasts.push(gone.map(i => [i, this._board[i]]));
    for (const i of gone) {
      const { type, color } = this._board[i];
      if (type === 'k') this._kings[color] = -1;
      this._clear(i);
    }
    this._updateCastlingRights();
  }

  _undoMove() {
    for (const [i, piece] of this._blasts.pop() ?? []) this._set(i, piece);
    return super._undoMove();
  }
}

const RACE_START = '8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1';

/**
 * Racing Kings: the first king on the eighth rank wins, and checks are not allowed. Black may
 * answer White's arrival with one last move: if the black king arrives too, it is a draw.
 */
export class RacingKings extends Chess {
  constructor(fen = RACE_START, options) { super(fen, options); }

  arrived(color) { return this._kings[color] < 8; }

  variantWin() {
    if (this.arrived('w') === this.arrived('b')) return null;
    if (this.arrived('b')) return 'King at the finish';
    return this._turn === 'b' && !this.canStillDraw() ? 'King at the finish' : null;
  }

  /** Black had one last move and did not use it to arrive as well. */
  variantLoss() { return this._turn === 'w' && this.arrived('w') && !this.arrived('b') ? 'King at the finish' : null; }

  variantDraw() { return this.arrived('w') && this.arrived('b'); }

  /** White has arrived; can the black king get there with the last move? */
  canStillDraw() { return this.arrived('w') && this._turn === 'b' && this._moves().some(m => m.piece === 'k' && m.to < 8); }

  isInsufficientMaterial() { return false; }

  /** Used to decide what is legal: no move may leave either king attacked. */
  _isKingAttacked() { return super._isKingAttacked('w') || super._isKingAttacked('b'); }

  _moves(options) {
    const over = this.arrived('b') || (this.arrived('w') && this._turn === 'w');
    return over ? [] : super._moves(options);
  }
}

const HORDE_START = 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1';

/**
 * Horde: White has 36 pawns and no king, and loses when every piece is gone. White's pawns on
 * the first rank may also move two squares.
 */
export class Horde extends Chess {
  constructor(fen = HORDE_START, options) { super(fen, options); }

  load(fen, options) { super.load(fen, { ...options, skipValidation: true }); }   // no white king

  variantWin() { return this.board().flat().some(p => p?.color === 'w') ? null : 'Horde destroyed'; }

  isInsufficientMaterial() { return false; }

  _moves(options = {}) {
    const moves = super._moves(options);
    const { piece = 'p', square } = options;
    if (this._turn !== 'w' || piece !== 'p') return moves;
    for (let from = index('a1'); from <= index('h1'); from++) {
      const free = this._board[from]?.type === 'p' && !this._board[from - 16] && !this._board[from - 32];
      if (free && (!square || from === index(square))) moves.push({ color: 'w', from, to: from - 32, piece: 'p', flags: NORMAL });
    }
    return moves;
  }
}

/**
 * Antichess: whoever has no move left wins, usually by losing every piece. Captures are
 * compulsory, a king is an ordinary piece (so there can be several) and there is no castling.
 */
export class Antichess extends Chess {
  load(fen, options) {
    const fields = fen.split(/\s+/);
    fields[2] = '-';
    super.load(fields.join(' '), { ...options, skipValidation: true });   // a side can be without a king
  }

  /** The player to move has won: the last move lost the game. */
  variantLoss() {
    if (this._moves().length) return null;
    return this.board().flat().some(p => p?.color === this._turn) ? 'No moves left' : 'All pieces gone';
  }

  /** Only bishops that can never meet. */
  isInsufficientMaterial() {
    const all = this.board().flat().filter(Boolean);
    const colors = side => new Set(all.filter(p => p.color === side).map(p => this.squareColor(p.square)));
    const [white, black] = [colors('w'), colors('b')];
    return all.every(p => p.type === 'b') && white.size === 1 && black.size === 1 && [...white][0] !== [...black][0];
  }

  _put(piece, square) {
    this._kings[piece.color] = -1;   // chess.js allows only one
    return super._put(piece, square);
  }

  _isKingAttacked() { return false; }

  _moves({ piece, square } = {}) {
    const moves = super._moves({ legal: false }).flatMap(m => (m.promotion === 'q' ? [m, { ...m, promotion: 'k' }] : [m]));
    const captures = moves.filter(m => m.captured);
    return (captures.length ? captures : moves)
      .filter(m => (!piece || m.piece === piece) && (!square || m.from === index(square)));
  }
}

/**
 * Crazyhouse: a captured piece changes sides and can later be dropped on an empty square. The
 * FEN lists the pieces in hand, "...RNBQKBNR[Pn]", and marks promoted pieces, "Q~", which go
 * back to being pawns. Drops carry `drop: true` and `uci`; their `from` is the square itself.
 */
export class Crazyhouse extends Chess {
  load(fen, options) {
    const fields = fen.split(/\s+/);
    const [, rows, inHand = ''] = fields[0].match(/^([^[]*)(?:\[(.*)\])?$/);
    this._pockets = { w: {}, b: {} };
    for (const c of inHand.replace('-', '')) {
      const pocket = this._pockets[c < 'a' ? 'w' : 'b'];
      pocket[c.toLowerCase()] = (pocket[c.toLowerCase()] ?? 0) + 1;
    }
    this._promoted = new Set();
    rows.split('/').forEach((row, y) => {
      let x = 0;
      for (const c of row) {
        if (c === '~') this._promoted.add(y * 16 + x - 1);
        else x += +c || 1;
      }
    });
    this._old = [];
    fields[0] = rows.replaceAll('~', '');
    super.load(fields.join(' '), options);
  }

  fen(options) {
    const fields = super.fen(options).split(' ');
    const rows = fields[0].split('/').map((row, y) => {
      let x = 0;
      return row.replace(/./g, c => {
        x += +c || 1;
        return c > '9' && this._promoted.has(y * 16 + x - 1) ? `${c}~` : c;
      });
    });
    const inHand = ['w', 'b'].map(color => IN_HAND.map(t => (color === 'w' ? t.toUpperCase() : t).repeat(this._pockets[color][t] ?? 0)).join(''));
    fields[0] = `${rows.join('/')}[${inHand.join('')}]`;
    return fields.join(' ');
  }

  /** The pieces a side can drop, most valuable first: ['q', 'p', 'p']. */
  pocket(color) { return IN_HAND.flatMap(t => Array(this._pockets[color][t] ?? 0).fill(t)); }

  isInsufficientMaterial() { return false; }   // no piece ever leaves the game

  move(move, options) {
    const drop = typeof move === 'string' ? move.match(/^([PNBRQ]?)@([a-h][1-8])/) : move.drop && [null, move.drop, move.to];
    if (!drop) return super.move(move, options);
    const type = drop[1].toLowerCase() || 'p';
    return this._withOnly(this._drops(type), () => asDrop(super.move({ from: drop[2], to: drop[2] }, options)));
  }

  /** drops: false leaves the drops out. */
  moves(options = {}) {
    if (!options.verbose || options.square || options.piece) return super.moves(options);
    const list = options.drops === false ? super._moves() : this._moves();
    return this._withOnly(list, () => super.moves(options).map((m, i) => (list[i].drop ? asDrop(m) : m)));
  }

  /** Runs f while the moves of this position (not of later ones) are already known; saves making them again and again. */
  _withOnly(list, f) {
    this._known = { depth: this._history.length, list };
    try { return f(); } finally { this._known = null; }
  }

  _moves(options = {}) {
    const wanted = options.piece || options.square;
    if (!wanted && this._known?.depth === this._history.length) return this._known.list;
    const moves = super._moves(options);
    return wanted ? moves : moves.concat(...Object.keys(this._pockets[this._turn]).map(type => this._drops(type)));
  }

  _drops(type) {
    const color = this._turn;
    const drops = [];
    if (!this._pockets[color][type]) return drops;
    const check = this.isCheck();
    for (let i = 0; i < 120; i++) {
      if (i & 0x88) { i += 7; continue; }
      if (this._board[i] || (type === 'p' && (i < 16 || i > 111))) continue;
      if (check) {   // the drop has to stand in the way
        this._board[i] = { type, color };
        const safe = !this.isCheck();
        delete this._board[i];
        if (!safe) continue;
      }
      drops.push({ color, from: i, to: i, piece: type, flags: NORMAL, drop: true });
    }
    return drops;
  }

  _moveToSan(move, moves) {
    if (!move.drop) return super._moveToSan(move, moves.filter(m => !m.drop));
    this._makeMove(move);
    const end = this.isCheck() ? (this.isCheckmate() ? '#' : '+') : '';
    this._undoMove();
    return `${move.piece.toUpperCase()}@${nameOf(move.to)}${end}`;
  }

  _makeMove(move) {
    const { color, from, to, piece, captured, promotion } = move;
    this._old.push({ pockets: this._pockets, promoted: this._promoted });
    const add = (type, n) => {
      const mine = this._pockets[color];
      this._pockets = { ...this._pockets, [color]: { ...mine, [type]: (mine[type] ?? 0) + n } };
    };
    if (move.drop) {
      add(piece, -1);
      this._push(move);
      this._set(to, { type: piece, color });
      this._epSquare = -1;
      this._halfMoves++;
      if (color === 'b') this._moveNumber++;
      this._turn = color === 'w' ? 'b' : 'w';
      return;
    }
    if (captured) add(this._promoted.has(to) ? 'p' : captured, 1);
    if (promotion || this._promoted.size) {
      const promoted = new Set(this._promoted);
      promoted.delete(to);
      if (promoted.delete(from) || promotion) promoted.add(to);
      this._promoted = promoted;
    }
    super._makeMove(move);
  }

  _undoMove() {
    const before = this._old.pop();
    if (before) { this._pockets = before.pockets; this._promoted = before.promoted; }
    const old = this._history.at(-1);
    if (!old?.move.drop) return super._undoMove();
    this._history.pop();
    this._clear(old.move.to);
    this._turn = old.turn;
    this._epSquare = old.epSquare;
    this._halfMoves = old.halfMoves;
    this._moveNumber = old.moveNumber;
    return old.move;
  }
}

/**
 * Chess960: only castling differs. FENs name the castling rooks by file ("HAha"). Castling
 * moves carry `uci`, the king taking its own rook, because that is how engines write them.
 */
export class Chess960 extends Chess {
  load(fen, options) {
    const fields = fen.split(/\s+/);
    const [rows, , castling = '-'] = fields;
    const squares = row => rows.split('/')[row].replace(/\d/g, n => ' '.repeat(+n));
    this._rookFiles = { w: {}, b: {} };
    let rights = '';
    for (const c of castling.replace('-', '')) {
      const color = c < 'a' ? 'w' : 'b';
      const letter = color === 'w' ? t => t.toUpperCase() : t => t;
      const row = squares(color === 'w' ? 7 : 0);
      const king = row.indexOf(letter('k'));
      // "KQkq" means the outermost rook on that side.
      const file = /[kq]/i.test(c)
        ? (/k/i.test(c) ? row.lastIndexOf(letter('r')) : row.indexOf(letter('r')))
        : 'abcdefgh'.indexOf(c.toLowerCase());
      if (king < 0 || row[file] !== letter('r')) continue;
      const side = file > king ? 'k' : 'q';
      this._rookFiles[color][side] = file;
      rights += letter(side);
    }
    fields[2] = 'KQkq'.replace(/./g, c => (rights.includes(c) ? c : '')) || '-';
    super.load(fields.join(' '), options);
  }

  fen(options) {
    const fields = super.fen(options).split(' ');
    fields[2] = fields[2].replace(/[KQkq]/g, c => {
      const file = 'abcdefgh'[this._rookFiles[c < 'a' ? 'w' : 'b'][c.toLowerCase()]];
      return c < 'a' ? file.toUpperCase() : file;
    });
    return fields.join(' ');
  }

  move(move, options) {
    if (typeof move === 'string') return this._withUci(super.move(move, options));
    const us = this._turn;
    const rook = this._board[index(move.to)];
    if (rook?.type === 'r' && rook.color === us && this._kings[us] === index(move.from)) {
      return this._withUci(super.move(index(move.to) > index(move.from) ? 'O-O' : 'O-O-O', options));
    }
    // A plain king move must not be mistaken for castling to the same square.
    this._noCastling = true;
    try { return super.move(move, options); } finally { this._noCastling = false; }
  }

  moves(options = {}) {
    const moves = super.moves(options);
    return options.verbose ? moves.map(m => this._withUci(m)) : moves;
  }

  _withUci(move) {
    const side = move.flags.match(/[kq]/)?.[0];
    if (side) move.uci = move.from + 'abcdefgh'[this._rookFiles[move.color][side]] + move.from[1];
    return move;
  }

  _moves(options = {}) {
    const us = this._turn;
    const rights = this._castling;
    this._castling = { w: 0, b: 0 };   // chess.js only knows castling from the e-file
    const moves = super._moves(options);
    this._castling = rights;
    const king = this._kings[us];
    const { piece, square } = options;
    if (this._noCastling || (piece && piece !== 'k') || (square && index(square) !== king) || this.isCheck()) return moves;
    for (const [flag, side] of SIDES) {
      if (!(rights[us] & flag)) continue;
      const move = { color: us, from: king, to: homeRow(us) + (side === 'k' ? 6 : 2), piece: 'k', flags: flag };
      if (this._canCastle(move)) moves.push(move);
    }
    return moves;
  }

  _castlingRook({ color, flags }) {
    const side = flags & KINGSIDE ? 'k' : 'q';
    return { from: homeRow(color) + this._rookFiles[color][side], to: homeRow(color) + (side === 'k' ? 5 : 3) };
  }

  _canCastle(move) {
    const rook = this._castlingRook(move);
    const all = [move.from, move.to, rook.from, rook.to];
    for (let i = Math.min(...all); i <= Math.max(...all); i++) {
      if (this._board[i] && i !== move.from && i !== rook.from) return false;
    }
    const them = move.color === 'w' ? 'b' : 'w';
    for (let i = Math.min(move.from, move.to); i <= Math.max(move.from, move.to); i++) {
      if (this._attacked(them, i)) return false;
    }
    // The rook may have been shielding the king.
    this._makeMove(move);
    const safe = !this._attacked(them, move.to);
    this._undoMove();
    return safe;
  }

  _makeMove(move) {
    const rights = { ...this._castling };
    const us = this._turn;
    const them = us === 'w' ? 'b' : 'w';
    if (move.flags & (KINGSIDE | QUEENSIDE)) {
      this._push(move);
      this._place(move, this._castlingRook(move), 'from', 'to');
      this._halfMoves++;
      if (us === 'b') this._moveNumber++;
      this._turn = them;
      this._epSquare = -1;
    } else {
      super._makeMove(move);
    }
    if (move.piece === 'k') rights[us] = 0;
    for (const [flag, side] of SIDES) {
      if (move.from === homeRow(us) + this._rookFiles[us][side]) rights[us] &= ~flag;
      if (move.to === homeRow(them) + this._rookFiles[them][side]) rights[them] &= ~flag;
    }
    this._castling = rights;
  }

  _undoMove() {
    const old = this._history.at(-1);
    if (!old || !(old.move.flags & (KINGSIDE | QUEENSIDE))) return super._undoMove();
    this._history.pop();
    this._turn = old.turn;
    this._castling = old.castling;
    this._epSquare = old.epSquare;
    this._halfMoves = old.halfMoves;
    this._moveNumber = old.moveNumber;
    this._place(old.move, this._castlingRook(old.move), 'to', 'from');
    return old.move;
  }

  /** Puts king and rook on their squares; both leave first, because their squares can overlap. */
  _place(king, rook, leave, arrive) {
    const { color } = king;
    delete this._board[king[leave]];
    delete this._board[rook[leave]];
    this._board[king[arrive]] = { type: 'k', color };
    this._board[rook[arrive]] = { type: 'r', color };
    this._kings[color] = king[arrive];
  }
}
