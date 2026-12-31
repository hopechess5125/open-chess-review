// Everything that knows about lichess.org and chess.com lives here.
// Classic script: shared by the content script, the review page and the tests.
(() => {
  const LICHESS_FINISHED = new Set([
    'mate', 'resign', 'stalemate', 'timeout', 'draw', 'outoftime', 'cheat',
    'noStart', 'unknownFinish', 'insufficientMaterialClaim', 'variantEnd', 'aborted',
  ]);
  const LICHESS_LIVE = new Set(['created', 'started']);
  // The kinds of chess that can be reviewed; the names are the keys of VARIANTS in core/variants.js.
  const LICHESS_VARIANTS = { standard: 'standard', fromPosition: 'standard', chess960: 'chess960', threeCheck: 'threeCheck', kingOfTheHill: 'kingOfTheHill', atomic: 'atomic', crazyhouse: 'crazyhouse', antichess: 'antichess', horde: 'horde', racingKings: 'racingKings' };
  // Chess.com's names for the type and the variant of a normal game.
  const CHESSCOM_KINDS = { 'chess Standard': 'standard', 'chess960 Chess960': 'chess960' };
  const USUAL_START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  // By Chess.com's names in the PGN, in lower case. start = the normal first position as Chess.com writes it, with
  // marks of its own; any other one is a custom game, which may have other rules too.
  const CHESSCOM_VARIANTS = {
    atomic: { variant: 'atomic', start: USUAL_START },
    giveaway: { variant: 'antichess', start: USUAL_START },
    crazyhouse: { variant: 'crazyhouse', start: `&8&8a${USUAL_START}` },
    'king of the hill': { variant: 'kingOfTheHill', start: 'rnbqkbnr/pppppppp/8/3^2^2a5/8/8/PPPPPPPP/RNBQKBNR' },
    '3 check': { variant: 'threeCheck', start: 'rnbq+3kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQ+3KBNR' },
    horde: { variant: 'horde', start: 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP' },
    'racing kings': { variant: 'racingKings', start: '^8a8/8/8/8/8/8/krbnNBRK/qrbnNBRQ' },
  };
  // Lichess pages whose path happens to look like an 8-character game id.
  const LICHESS_PAGES = new Set(['analysis', 'training', 'practice', 'features']);

  // Chess.com puts the language first, as in /de/play or /pt-BR/play.
  const LANGUAGE = /^\/[a-z]{2,3}(?:-[a-zA-Z0-9]{2,4})?(?=\/)/;
  /**
   * Chess.com pages where a game may be going on, bots and coaches included. A game can start here before the
   * address changes to its own page.
   */
  const CHESSCOM_PLAY = /^\/(?:play|live|variants|4-player-chess|game|daily\/game)(?:\/|$)/;
  /** A variant game gets the number of the shown move in its address, but only after it has ended. */
  const CHESSCOM_VARIANT_OVER = /^\/variants\/(?:[\w-]+\/)?game\/(\d+)\/\d+\/\d+\/?$/;

  /** What a URL is: null (not a game), {playing:true}, or a game reference. variantPage = the game is read from the page. */
  function parseUrl(href) {
    let url;
    try { url = new URL(href); } catch { return null; }
    if (url.hostname === 'lichess.org') {
      const m = url.pathname.match(/^\/(?:game\/)?([a-zA-Z0-9]{8})([a-zA-Z0-9]{4})?(?:\/(white|black))?\/?$/);
      if (!m || LICHESS_PAGES.has(m[1])) return null;
      return { site: 'lichess', id: m[1], orientation: m[3] || null };
    }
    if (url.hostname === 'www.chess.com') {
      const path = url.pathname.replace(LANGUAGE, '');
      const m = path.match(/^\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)(?:\/|$)/);
      if (m) return { site: 'chesscom', id: m[2], pool: m[1] || null, orientation: null };
      const v = path.match(CHESSCOM_VARIANT_OVER);
      if (v) return { site: 'chesscom', id: v[1], variantPage: url.pathname, orientation: null };
      if (CHESSCOM_PLAY.test(path)) return { site: 'chesscom', playing: true };
    }
    return null;
  }

  function gameApiUrl(ref) {
    return ref.site === 'lichess'
      ? `https://lichess.org/game/export/${ref.id}?clocks=false&evals=false&opening=false`
      : `https://www.chess.com/callback/${ref.pool}/game/${ref.id}`;
  }

  /**
   * Addresses to ask, in order. Chess.com's short links do not say whether a game was
   * live or daily. New live games have 12-digit ids and are "not found" while being
   * played, so a long id is never looked up as a daily game: an unrelated finished
   * daily game must not make a running one look finished.
   */
  function candidates(ref) {
    if (ref.site === 'lichess' || ref.pool) return [ref];
    const pools = ref.id.length <= 10 ? ['live', 'daily'] : ['live'];
    return pools.map(pool => ({ ...ref, pool }));
  }

  /** Which side the site's own board shows at the bottom; null when unknown. */
  function boardSide(ref, doc) {
    if (ref?.site !== 'lichess') return null;   // Chess.com says it in the game data
    const board = doc.querySelector('.main-board .cg-wrap, .round__app__board .cg-wrap, .cg-wrap');
    if (!board) return null;
    return board.classList.contains('orientation-black') ? 'black' : 'white';
  }

  const TCN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?{~}(^)[_]@#$,./&-*++=';
  const square = i => 'abcdefgh'[i % 8] + (Math.floor(i / 8) + 1);

  /** Chess.com's two-characters-per-move notation -> UCI moves. */
  function decodeTcn(text) {
    if (text.length % 2) throw new Error('Unexpected move data');
    const moves = [];
    for (let i = 0; i < text.length; i += 2) {
      const from = TCN.indexOf(text[i]);
      let to = TCN.indexOf(text[i + 1]);
      if (from < 0 || from > 63 || to < 0) throw new Error('Unexpected move data');
      let promotion = '';
      if (to > 63) {
        promotion = 'qnrb'[Math.floor((to - 64) / 3)];
        if (!promotion) throw new Error('Unexpected move data');
        to = from + (from < 16 ? -8 : 8) + ((to - 1) % 3) - 1;
      }
      moves.push(square(from) + square(to) + promotion);
    }
    return moves;
  }

  /**
   * Raw site response -> {state, game?, reason?}.
   * 'finished' is only ever returned when the site explicitly says so.
   */
  function readGame(ref, data) {
    return ref.site === 'lichess' ? readLichess(ref, data) : readChesscom(ref, data);
  }

  function readLichess(ref, d) {
    if (!d || LICHESS_LIVE.has(d.status)) return { state: d ? 'live' : 'unknown' };
    if (!LICHESS_FINISHED.has(d.status)) return { state: 'unknown', reason: 'Unrecognised game status' };
    const variant = Object.hasOwn(LICHESS_VARIANTS, d.variant) ? LICHESS_VARIANTS[d.variant] : null;
    if (!variant) return { state: 'unsupported', reason: 'This variant cannot be reviewed yet' };
    const moves = (d.moves || '').split(' ').filter(Boolean);
    if (moves.length < 2) return { state: 'unsupported', reason: 'Too few moves to review' };
    const player = p => ({
      name: p?.user?.name || (p?.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous'),
      title: p?.user?.title || '',
      rating: p?.rating || null,
    });
    return {
      state: 'finished',
      game: {
        finished: true,
        site: 'lichess',
        variant,
        id: ref.id,
        url: `https://lichess.org/${ref.id}`,
        orientation: ref.orientation || 'white',
        white: player(d.players?.white),
        black: player(d.players?.black),
        result: d.winner === 'white' ? '1-0' : d.winner === 'black' ? '0-1' : '½-½',
        wonOnTime: d.status === 'outoftime' && Boolean(d.winner),
        startFen: d.initialFen || null,
        moves,
      },
    };
  }

  function readChesscom(ref, d) {
    const g = d?.game;
    if (!g || typeof g.isFinished !== 'boolean') {
      return { state: 'unknown', reason: 'Chess.com sent an unexpected response' };
    }
    if (!g.isFinished) return { state: 'live' };
    const h = g.pgnHeaders || {};
    const kind = `${g.type || 'chess'} ${h.Variant || 'Standard'}`;
    if (!Object.hasOwn(CHESSCOM_KINDS, kind)) return { state: 'unsupported', reason: 'Only standard chess and Chess960 can be reviewed' };
    const variant = CHESSCOM_KINDS[kind];
    if (variant === 'chess960' && !h.FEN) return { state: 'unknown', reason: 'Chess.com sent no starting position' };
    if (typeof g.moveList !== 'string') return { state: 'unknown', reason: 'Chess.com sent no move list' };
    let moves;
    try { moves = decodeTcn(g.moveList); } catch (e) { return { state: 'unknown', reason: e.message }; }
    if (moves.length < 2) return { state: 'unsupported', reason: 'Too few moves to review' };
    return {
      state: 'finished',
      game: {
        finished: true,
        site: 'chesscom',
        variant,
        id: ref.id,
        url: `https://www.chess.com/game/${ref.pool}/${ref.id}`,
        // The bottom player is the signed-in user when they played this game.
        orientation: d.players?.bottom?.color === 'black' ? 'black' : 'white',
        white: { name: h.White || 'White', title: '', rating: Number(h.WhiteElo) || null },
        black: { name: h.Black || 'Black', title: '', rating: Number(h.BlackElo) || null },
        result: (h.Result || '').replace('1/2-1/2', '½-½'),
        wonOnTime: / won on time$/.test(h.Termination),
        startFen: h.FEN || null,
        moves,
      },
    };
  }

  const PGN_TAG = /\[(\w+)\s+"([^"]*)"\]/g;
  const PGN_TAGS = /(?:\[\w+\s+"[^"]*"\]\s*){3,}/g;
  const PGN_RESULT = /^(?:1-0|0-1|1\/2-1\/2)/;
  const PGN_SKIP = /^(?:\s+|\{[^}]*\}|\d+(?::[WB])?\.+)/;   // comments and numbers such as 9... or 9:W.
  const PGN_MOVE = /^(?:O-O(?:-O)?|[QRBN]?@[a-h][1-8]|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[KQRBN])?)[+#]?/;
  const PGN_ENDING = /^[A-Z](?=[\s{])/;   // how the game ended, e.g. R = resigned; not a move

  /** The moves up to the result, or null when something else comes first. */
  function readMoves(text, result) {
    const moves = [];
    let ended = false;
    for (let rest = text; rest;) {
      const end = rest.match(PGN_RESULT);
      if (end) return end[0] === result ? moves : null;
      const skip = rest.match(PGN_SKIP);
      const move = !skip && !ended && rest.match(PGN_MOVE);
      const ending = !skip && !move && !ended && rest.match(PGN_ENDING);
      if (move) moves.push(move[0].replace(/^@/, 'P@'));   // Chess.com leaves out the P of a dropped pawn
      if (ending) ended = true;
      const found = skip || move || ending;
      if (!found) return null;
      rest = rest.slice(found[0].length);
    }
    return null;
  }

  /**
   * A finished Chess.com variant game, from the PGN somewhere in the page's text: only the text counts, not where
   * it is. Without a PGN the answer has no game; the page may only add it when its PGN tab is open.
   */
  function readVariantPage(ref, doc) {
    const unsupported = reason => ({ state: 'unsupported', reason });
    for (const text of [doc.body.textContent, ...[...doc.querySelectorAll('textarea, input')].map(e => e.value)]) {
      for (const block of text.matchAll(PGN_TAGS)) {
        const tags = Object.fromEntries([...block[0].matchAll(PGN_TAG)].map(m => [m[1], m[2]]));
        if (!tags.Site?.endsWith(`/game/${ref.id}`)) continue;
        if (tags.GameOver !== '1') return { state: 'live' };
        const name = (tags.Variant || '').toLowerCase();
        if (!Object.hasOwn(CHESSCOM_VARIANTS, name)) return unsupported('This Chess.com variant cannot be reviewed yet');
        const { variant, start } = CHESSCOM_VARIANTS[name];
        if (!tags.FEN?.startsWith(`${start} w `)) return unsupported('Games with a custom starting position cannot be reviewed');
        const moves = readMoves(text.slice(block.index + block[0].length), tags.Result);
        if (!moves) return unsupported('The moves of this game could not be read');
        if (moves.length < 2) return unsupported('Too few moves to review');
        if (variant === 'antichess' && moves.some(m => m.startsWith('O-O'))) return unsupported('Giveaway games with castling cannot be reviewed');
        return {
          state: 'finished',
          game: {
            finished: true,
            site: 'chesscom',
            variant,
            id: ref.id,
            url: `https://www.chess.com${ref.variantPage}`,
            orientation: 'white',
            white: { name: tags.White || 'White', title: '', rating: Number(tags.WhiteElo) || null },
            black: { name: tags.Black || 'Black', title: '', rating: Number(tags.BlackElo) || null },
            result: tags.Result.replace('1/2-1/2', '½-½'),
            wonOnTime: tags.Termination === 'Forfeit on time' && tags.Result !== '1/2-1/2',
            startFen: null,
            moves,
          },
        };
      }
    }
    return { state: 'finished' };
  }

  /** Whether Lichess shows a result on the page. Only a hint to ask now: readGame decides whether the game is over. */
  const showsResult = (ref, doc) => ref?.site === 'lichess' && Boolean(doc.querySelector('.result-wrap'));

  async function fetchGame(ref, timeoutMs = 10000) {
    const signal = AbortSignal.timeout(timeoutMs);   // a request can hang forever, e.g. when the connection drops
    try {
      for (const candidate of candidates(ref)) {
        const res = await fetch(gameApiUrl(candidate), {
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
          cache: 'no-store',
          signal,
        });
        if (res.status === 404) continue;
        if (!res.ok) return { state: 'unknown', reason: `The site answered with error ${res.status}` };
        return readGame(candidate, await res.json());
      }
      // Lichess has other pages with 8-letter addresses; those are simply not games.
      if (ref.site === 'lichess') return { state: 'none' };
      return { state: 'unknown', reason: 'Chess.com does not share this game. It may still be running, or be a guest game' };
    } catch {
      return { state: 'unknown', reason: signal.aborted ? 'The site took too long to answer' : 'Could not read the game from the site' };
    }
  }

  globalThis.OCR_SITES = { parseUrl, readGame, decodeTcn, fetchGame, readVariantPage, candidates, boardSide, showsResult };
})();
