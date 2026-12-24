// Boards for the chess variants. Each one is a normal chess.js board with its own extra
// rule, so everything built on chess.js (lines, exchanges, legality, undo) works unchanged.
import { Chess } from '../vendor/chess.js';

const CENTER = new Set(['d4', 'e4', 'd5', 'e5']);
const CHECKS_TO_WIN = 3;
const KINGSIDE = 32;    // chess.js' own move and castling-right flags
const QUEENSIDE = 64;
const SIDES = [[KINGSIDE, 'k'], [QUEENSIDE, 'q']];
const index = sq => (8 - sq[1]) * 16 + 'abcdefgh'.indexOf(sq[0]);
const nameOf = i => 'abcdefgh'[i & 7] + (8 - (i >> 4));
const homeRow = color => (color === 'w' ? 112 : 0);

/** The same position on a board of the same kind; fen = another position for that kind of board. */
export const copy = (chess, fen = chess.fen()) => new chess.constructor(fen, { skipValidation: true });

/** How the last move won the game, or null when the game goes on or is drawn. */
export const wonBy = chess => (chess.isCheckmate() ? 'Checkmate' : chess.variantWin?.() ?? null);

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
