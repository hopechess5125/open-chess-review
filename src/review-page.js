// The review page: runs the guard, then the engine, then shows the result.
import { Chessground } from './vendor/chessground.min.js';
import { createGuard, findBlockers, siteNames, sitePatterns } from './core/guard.js';
import { analysePositions } from './core/engine.js';
import { buildReview, finalPosition, replay } from './core/review.js';
import { lostBy, wonBy } from './core/boards.js';
import { DEFAULT_LEVEL, SLOW_COMPUTER, levelFor, levelsOf, variantOf } from './core/variants.js';
import { NAME, uciMove, uciOf } from './core/tactics.js';
import { deepen } from './core/critical.js';
import { completeLines } from './core/lines.js';
import { destinations, dropSquares, judgeLast, movesBetween, pathOf, stepOf } from './core/explore.js';
import { jokesFor } from './core/jokes.js';
import { TIPS, TIP_MS } from './core/tips.js';
import { DECIDE_MS, PATIENCE_MS, projectedMs, roughly, sampleFirst } from './core/speed.js';
import { formatScore, negate, shortScore, winPercent } from './core/score.js';
import { LABELS } from './core/classify.js';
import { nextKeyMoment } from './core/key-moments.js';
import { CAUSES, MIN_GAMES, addRecord, gameRecord, lessons, phaseOf, trends } from './core/improve.js';

const { parseUrl } = globalThis.OCR_SITES;
const $ = id => document.getElementById(id);
const WORKERS = Math.max(1, Math.min(8, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
const QUICK = { depth: 10, nodes: 200000 };   // well under a second
const DOTS = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}
function svg(tag, props, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}
const badge = (label, small) =>
  el('span', { class: `badge${small ? ' small' : ''}`, style: `background:${LABELS[label].color}`, 'aria-hidden': 'true' }, LABELS[label].symbol);

let game, variant, played, openings, board;
let evals = [];
let review = null;
let jokes = new Map();     // of the finished review: move -> joke
let me = 'w';              // the side whose games are saved
let history = {};          // saved counts per player
let ply = 0;
// Lines next to the game are {ply, steps, index}: the game's first `ply` moves, then the steps up to `index`.
let own = null;            // the moves the user is trying out
let preview = null;        // while looking at one of the engine's lines; row = that line, as shown
let results = new Map();   // FEN -> engine result, for positions outside the game
let quick = new Map();     // the same from a very short search, for the evaluation bar while waiting
let completed = new Set(); // FENs whose result has had its short line completed
let judging = null;        // {steps, abort} while the engine looks at such a line
let gameEvals = [];        // the results the finished review was built from
let dropping = null;       // Crazyhouse: the piece in hand that was picked up
let orientation = 'white';
let level;                 // how deep the engine looks, see core/variants.js
let deeper = new Map();    // position index -> result of the second, deeper search
let spent = 0;             // milliseconds of analysis for this review so far
let chosen = false;        // the user picked the depth, so it is never changed for them
let player = null;         // timer while playing to the next key moment

// ---------- fair-play guard and analysis ----------

let run = null;            // AbortController of the running analysis

function stopJudging() { judging?.abort.abort(); judging = null; }
function stopEngine() { run?.abort(); run = null; stopJudging(); }

const guard = createGuard({
  find: onBlocker => findBlockers(chrome, parseUrl, onBlocker),
  onFound: blocker => {
    stopEngine();
    if ($('blocked').hidden) showBlocked([blocker]);
  },
  onBlocked: blockers => {
    stopEngine();
    showBlocked(blockers);
  },
  onSafe: () => {
    $('blocked').hidden = true;
    if (review) judge();
    else if (!run) analyse();
  },
});

function showBlocked(blockers) {
  stopPlaying();
  const kinds = new Set(blockers.map(b => b.kind));
  const live = kinds.has('live');
  $('blocked').hidden = false;
  $('blocked-title').textContent = live ? 'Paused: a game is in progress'
    : kinds.has('permission') ? 'Site access needed' : 'Paused: checking an open game tab';
  $('blocked-text').textContent = live
    ? 'To keep things fair, reviews stay off while a live game or a page for playing is open in any tab. This continues by itself when the game is over or the tab is closed.'
    : kinds.has('permission')
      ? `Without access to ${siteNames(chrome)}, the extension cannot check that you are not in the middle of a game.`
      : 'This tab has not confirmed that its game is over. The review continues by itself when it does. If it takes long, open the tab and reload it, or close it.';
  $('blocked-tabs').replaceChildren(...blockers.map(b => (b.kind === 'permission'
    ? el('button', { onclick: () => chrome.permissions.request({ origins: sitePatterns(chrome) }).then(guard) }, 'Allow access')
    : b.tabId === undefined ? '' : el('button', { onclick: () => chrome.tabs.update(b.tabId, { active: true }) }, `Go to: ${b.title || 'game tab'}`))));
}

/** The line on the board, or null when the board shows the game. */
const beside = () => preview ?? own;
const boardAt = line => (line ? pathOf(played, line.ply, line.steps.slice(0, line.index + 1)).boards.at(-1) : played.boards[ply]);
/** The result for a position beside the game, if it is known. */
const resultFor = (chess, fen) => finalPosition(chess) ?? results.get(fen) ?? gameEvals[played.fens.indexOf(fen)];
const whiteScore = (fen, { lines: [top] }) => {
  const score = top.mate !== undefined ? { mate: top.mate } : { cp: top.cp };
  return fen.split(' ')[1] === 'w' ? score : negate(score);
};

/** Has the engine look at the line beside the game: the position on the board first. Only called by guard(). */
async function judge() {
  const line = beside();
  if (!line || judging) return;
  const mine = { steps: line.steps, abort: new AbortController() };
  const { boards, fens } = pathOf(played, line.ply, line.steps);
  const here = line.ply + 1 + line.index;
  const unknown = i => !resultFor(boards[i], fens[i]);
  const jobs = [here, ...boards.keys()].filter((i, n, all) => i > line.ply && unknown(i) && all.indexOf(i) === n)
    .map(index => ({ index, fen: fens[index] }));
  const search = (list, limits, onResult) => analysePositions(list, {
    ...limits, workers: WORKERS, signal: mine.abort.signal,
    createWorker: () => new Worker(variant.engine.script), options: variant.options,
    onResult: (i, r) => { onResult(i, r); draw(); },
  });
  const full = { depth: level.depth, nodes: level.nodes };
  judging = mine;
  try {
    if (unknown(here) && !quick.has(fens[here])) await search(jobs.slice(0, 1), QUICK, (i, r) => quick.set(fens[i], r));
    if (jobs.length) await search(jobs, full, (i, r) => results.set(fens[i], r));
    // An own move also shows what follows it, and what was better.
    const at = own && line === own && !mine.abort.signal.aborted ? here - 1 : null;
    if (at !== null && [at, at + 1].some(i => !completed.has(fens[i]))) {
      const pair = { boards: boards.slice(at, at + 2), moves: [pathOf(played, line.ply, line.steps).moves[at]] };
      const evals = [at, at + 1].map(i => resultFor(boards[i], fens[i]));
      const done = await completeLines({ played: pair, evals, search: (list, onResult) => search(list, full, onResult) });
      if (!mine.abort.signal.aborted) {
        done.forEach((r, k) => { results.set(fens[at + k], r); completed.add(fens[at + k]); });
        draw();
      }
    }
  } catch (e) { console.error('The line could not be evaluated', e); }
  if (judging !== mine) return;
  judging = null;
  if (beside() !== line) guard();   // meanwhile another move of the line was picked
}

/** Shows the tips one after the other, from a random one on. */
function startTips() {
  const tips = TIPS.filter(t => !t.includes('Chess.com') || siteNames(chrome).includes('chess.com'));
  let at = Math.floor(Math.random() * tips.length);
  const show = () => { $('tip').textContent = `💡 ${tips[at++ % tips.length]}`; };
  show();
  setInterval(show, TIP_MS);
}

async function analyse() {
  const mine = new AbortController();
  run = mine;
  $('progress').hidden = false;
  $('tip').hidden = false;
  $('retry').hidden = true;
  const todo = played.fens.map((fen, index) => ({ fen, index })).filter(j => !evals[j.index]);
  // Unless the user chose the depth, the first positions show whether this computer is fast enough for it.
  const sample = Math.max(3, WORKERS);
  let timing = !chosen && level.id !== levelsOf(variant)[0].id;
  const jobs = timing ? sampleFirst(todo, sample) : todo;
  const started = performance.now();
  let done = 0;
  const checkSpeed = () => {
    if (!timing || run !== mine) return;
    timing = false;
    const ms = projectedMs({
      elapsed: performance.now() - started, done, running: Math.min(WORKERS, jobs.length - done), total: jobs.length,
    });
    if (ms > PATIENCE_MS) useFast(ms);
  };
  const progress = () => {
    const done = evals.filter(Boolean).length;
    $('bar').value = done / played.fens.length;
    $('progress-text').textContent = `Analyzing position ${done} of ${played.fens.length}…`;
  };
  progress();
  if (timing) setTimeout(checkSpeed, DECIDE_MS);
  try {
    const finished = await analysePositions(jobs, {
      depth: level.depth, nodes: level.nodes, workers: WORKERS, signal: mine.signal,
      createWorker: () => new Worker(variant.engine.script), options: variant.options,
      onResult: (i, r) => {
        evals[i] = r;
        progress();
        if (++done >= sample && done < jobs.length) checkSpeed();
      },
    });
    timing = false;
    spent += performance.now() - started;
    if (!finished || run !== mine) return;
    const best = level.critical ? await searchCritical(mine) : evals;
    if (run !== mine) return;
    const complete = await searchLines(mine, best);
    if (run !== mine) return;
    const built = buildReview(played, complete, openings);
    await remember(built);
    if (run !== mine) return;
    review = built;
    jokes = jokesFor(review.moves, game);
    gameEvals = complete;
    $('progress').hidden = true;
    renderReview();
  } catch (e) {
    timing = false;
    if (run !== mine) return;
    $('retry').hidden = false;
    $('tip').hidden = true;
    $('progress-text').textContent = `The analysis failed: ${e.message}`;
    console.error(e);
  }
}

/** Searches the critical positions again; on a slow computer only for as long as the user's patience lasts. */
async function searchCritical(mine) {
  return deepen({
    played, evals, openings, deeper,
    search: jobs => searchMore(mine, jobs, level.critical, 'Looking deeper at critical position', (i, r) => deeper.set(i, r)),
  });
}

/** Continues the lines that the engine cut short. */
const searchLines = (mine, best) => completeLines({
  played, evals: best,
  search: (jobs, onResult) => searchMore(mine, jobs, { depth: level.depth, nodes: level.nodes }, 'Following line', onResult),
});

/** A search after the main one; resolves to false when it was stopped or the user's patience ran out. */
async function searchMore(mine, jobs, limits, doing, onResult) {
  const left = level.hurry ? PATIENCE_MS - spent : null;
  if (left !== null && left <= 0) return false;
  const started = performance.now();
  let done = 0;
  const progress = () => {
    $('bar').value = done / jobs.length;
    $('progress-text').textContent = `${doing} ${done} of ${jobs.length}…`;
  };
  progress();
  const finished = await analysePositions(jobs, {
    ...limits, workers: WORKERS,
    signal: left === null ? mine.signal : AbortSignal.any([mine.signal, AbortSignal.timeout(left)]),
    createWorker: () => new Worker(variant.engine.script), options: variant.options,
    onResult: (i, r) => { onResult(i, r); done++; progress(); },
  });
  spent += performance.now() - started;
  return finished;
}

// Each variant has its own habits, so its games are counted apart.
const historyKey = c => `${game.site}:${sideName(c).toLowerCase()}${game.variant === 'standard' ? '' : `:${game.variant}`}`;
const isAnonymous = c => game.site === 'lichess' && sideName(c) === 'Anonymous';

/** Saves this game's counts for the player; a storage problem must not cost the user the review. */
async function remember(built) {
  try {
    await navigator.locks.request('history', async () => {
      history = (await chrome.storage.local.get('history')).history || {};
      // Lichess links do not say which side you played, so a player with saved games comes first.
      const saved = c => history[historyKey(c)]?.length || 0;
      const [bottom, top] = game.orientation === 'black' ? ['b', 'w'] : ['w', 'b'];
      me = saved(top) > saved(bottom) ? top : bottom;
      if (isAnonymous(me)) return;
      history = { ...history, [historyKey(me)]: addRecord(history[historyKey(me)] || [], gameRecord(built, me, game.id)) };
      await chrome.storage.local.set({ history });
    });
  } catch (e) { console.error('The history could not be saved', e); }
}

async function clearHistory() {
  await navigator.locks.request('history', () => chrome.storage.local.remove('history'));
  history = {};
  renderReport();
}

/** Starts the review again at the quickest level, and says why. */
function useFast(expectedMs) {
  const slow = level.name;
  level = SLOW_COMPUTER;
  $('depth').value = String(level.id);
  $('depth-note').textContent = `Using ${level.name}, because ${slow} would take ${roughly(expectedMs)} on this computer. You can still choose it above.`;
  $('depth-note').hidden = false;
  restart();   // the stopped attempt still adds its time to `spent`: the user has been waiting
}

/** After a failed analysis: keeps the positions that are done, and checks for live games first. */
function retry() {
  stopEngine();
  guard();
}

function restart() {
  stopPlaying();
  stopEngine();
  review = null;
  preview = null;
  own = null;
  results = new Map();
  quick = new Map();
  completed = new Set();
  deeper = new Map();
  spent = 0;
  evals = played.boards.map(finalPosition);
  for (const id of ['coach', 'graph', 'summary']) $(id).hidden = true;
  $('report-wait').hidden = false;
  selectTab('report');
  renderPlayers();
  renderMoves();
  show(ply);
  guard();
}

function watchTabs() {
  const recheck = () => guard();
  chrome.tabs.onCreated.addListener(recheck);
  chrome.tabs.onRemoved.addListener(recheck);
  chrome.tabs.onUpdated.addListener((_id, change) => { if (change.url || change.status) recheck(); });
  setInterval(recheck, 5000);
}

// ---------- display ----------

const percent = v => (v == null ? '–' : `${v.toFixed(1)}%`);
const sideName = c => (c === 'w' ? game.white.name : game.black.name);

const GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
/** Crazyhouse: the pieces a player can drop; buttons when it is their turn. */
function renderPocket(types, active) {
  const counts = Object.keys(GLYPHS).map(t => [t, types.filter(x => x === t).length]).filter(([, n]) => n);
  const text = counts.map(([t, n]) => `${n} ${NAME[t]}${n > 1 ? 's' : ''}`).join(', ') || 'nothing';
  const content = ([t, n]) => [`${GLYPHS[t]}\uFE0E`, ...(n > 1 ? [el('small', {}, String(n))] : [])];
  if (!active) {
    return el('span', { class: 'pocket', role: 'img', title: `In hand: ${text}`, 'aria-label': `In hand: ${text}` },
      ...counts.map(c => el('span', {}, ...content(c))));
  }
  return el('span', { class: 'pocket', role: 'group', 'aria-label': 'In hand' }, ...counts.map(c => el('button', {
    title: `Drop a ${NAME[c[0]]}: click it, then a square`, 'aria-label': `Drop a ${NAME[c[0]]}`, 'aria-pressed': String(dropping === c[0]),
    onclick: () => { stopPlaying(); dropping = dropping === c[0] ? null : c[0]; draw(); },
  }, ...content(c))));
}

/** The side at the bottom of the board. */
const below = () => (variant.whiteBelow ? 'white' : orientation);

function renderPlayers() {
  const sofar = review?.accuracyAt(ply);
  const at = boardAt(beside());
  const checks = at.checksLeft && (color => at.checksLeft(color));
  const fill = (node, color) => {
    const p = color === 'w' ? game.white : game.black;
    node.replaceChildren(
      el('span', { class: `dot ${color}` }),
      el('span', { class: 'name' }, `${p.title ? `${p.title} ` : ''}${p.name}`),
      el('span', { class: 'dim' }, p.rating ? `${p.rating}` : ''),
      ...(checks ? [el('span', { class: 'dim' }, `Checks: ${3 - checks(color)} of 3`)] : []),
      ...(at.pocket ? [renderPocket(at.pocket(color), Boolean(review) && at.turn() === color)] : []),
      ...(sofar ? [el('span', { class: 'sofar', title: 'Accuracy counting only the moves up to this position' },
        'Accuracy so far ', el('b', {}, percent(sofar[color])))] : []),
    );
  };
  fill($('top-player'), below() === 'white' ? 'b' : 'w');
  fill($('bottom-player'), below() === 'white' ? 'w' : 'b');
}

function renderMoves() {
  const box = $('moves');
  const rows = [];
  const turn = played.boards[0].turn();
  let n = played.boards[0].moveNumber();
  played.moves.forEach((m, i) => {
    if (m.color === 'w' || i === 0) rows.push(el('span', { class: 'no' }, `${n}.`));
    if (i === 0 && turn === 'b') rows.push(el('span', { class: 'dim' }, '…'));
    const label = review?.moves[i].label;
    rows.push(el('button', { class: m.color, 'data-ply': i + 1, onclick: () => go(i + 1), 'aria-label': `${m.san}${label ? `, ${LABELS[label].name}` : ''}` },
      ...(label ? [badge(label, true)] : []), m.san));
    if (m.color === 'b') n++;
  });
  box.replaceChildren(...rows);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function renderLessons(us) {
  const groups = lessons(review, us);
  const moves = groups.flatMap(g => g.moves);
  const phases = ms => ['Opening', 'Middlegame', 'Endgame'].map(p => [p, ms.filter(m => phaseOf(review, m.ply) === p).length])
    .filter(([, n]) => n).map(([p, n]) => `${p} ${n}`).join(', ');
  return el('section', { id: 'lessons' },
    el('h2', {}, us === me ? 'What you can improve' : `What ${sideName(us)} can improve`),
    ...(groups.length ? groups.map(({ cause, moves: ms }) => el('div', { class: `lesson${cause === 'quiet' ? ' unclear' : ''}` },
      el('h3', {}, CAUSES[cause].name),
      el('p', { class: 'dim' }, `${CAUSES[cause].tip}${cause === 'quiet' ? ` (${phases(ms)})` : ''}`),
      el('div', { class: 'jumps' }, ...ms.map(m => el('button', { onclick: () => go(m.ply), 'aria-label': `Go to ${m.move.san}, ${LABELS[m.label].name}` },
        badge(m.label, true), `${m.before.moveNumber()}${m.move.color === 'w' ? '.' : '…'} ${m.move.san}`)))))
      : [el('p', { class: 'dim' }, 'No mistakes, misses or blunders in this game.')]),
    ...(moves.length > 1 ? [el('p', { class: 'dim' }, `By phase: ${phases(moves)}`)] : []));
}

function renderHistory(us) {
  const records = history[historyKey(us)] || [];
  if (!records.length) return [];
  const t = trends(records);
  const gamesName = game.variant === 'standard' ? 'games' : `${variant.name} games`;
  const clear = el('button', { class: 'quiet', onclick: () => {
    if (clear.dataset.sure) { clearHistory(); return; }
    clear.dataset.sure = '1';
    clear.textContent = 'Click again to delete all saved history';
  } }, 'Clear history');
  const most = t && Math.max(...t.causes.map(c => c.count), 1);
  const body = !t ? [el('p', { class: 'dim' }, `Patterns appear after ${MIN_GAMES} reviewed games. ${plural(records.length, 'game')} so far.`)] : [
    el('p', { class: 'dim' }, `${plural(t.total, 'serious mistake')} in the last ${t.games} games reviewed.`),
    ...t.causes.map(({ cause, count }) => el('div', { class: `bar${cause === 'quiet' ? ' unclear' : ''}` },
      el('span', {}, CAUSES[cause].name), el('b', {}, String(count)),
      el('i', { style: `width:${(100 * count) / most}%`, 'aria-hidden': 'true' }))),
    ...(t.ahead ? [el('p', {}, `${t.ahead} of ${t.total} came when the game was already going well (70% or better).`)] : []),
    el('table', {}, el('tr', {}, el('th', { class: 'label', scope: 'col' }, 'Serious mistakes'), el('th', { scope: 'col' }, 'Count'), el('th', { scope: 'col' }, 'Of moves')),
      ...t.phases.filter(p => p.moves).map(p => el('tr', {}, el('th', { class: 'label', scope: 'row' }, `${p.name}${p.name === t.weakest ? ' (weakest)' : ''}`),
        el('td', {}, String(p.mistakes)), el('td', {}, percent(p.rate))))),
  ];
  return [el('section', { id: 'history' }, el('h2', {}, us === me ? `Your recent ${gamesName}` : `${sideName(us)}: recent ${gamesName}`), ...body,
    el('p', { class: 'dim' }, 'Saved only in this browser. ', clear))];
}

function renderReport() {
  // Your side comes first, matching the bottom of the board.
  const [us, them] = orientation === 'white' ? ['w', 'b'] : ['b', 'w'];
  const total = c => el('div', { class: 'total' },
    el('span', { class: 'who' }, el('span', { class: `dot ${c}` }), el('span', { class: 'name' }, sideName(c))),
    el('strong', {}, percent(review.accuracy[c])));
  const head = first => el('tr', {}, el('th', { class: 'label', scope: 'col' }, first),
    ...[us, them].map(c => el('th', { scope: 'col' }, c === 'w' ? 'White' : 'Black')));
  const row = (label, cells, cls = '') => el('tr', { class: cls },
    el('th', { class: 'label', scope: 'row' }, ...label), ...cells.map(c => el('td', {}, String(c))));

  $('summary').replaceChildren(
    el('h2', {}, 'Accuracy'),
    el('div', { class: 'totals' }, total(us), total(them)),
    el('table', {}, head('By phase'), ...review.phases.map(p => (p.accuracy
      ? row([p.name], [us, them].map(c => percent(p.accuracy[c])))
      : row([p.name], ['–', '–'], 'none')))),
    renderLessons(us),
    ...renderHistory(us),
    el('table', {}, head('Moves'), ...Object.keys(LABELS).map(l => {
      const cells = [us, them].map(c => review.counts[c][l]);
      return row([badge(l, true), LABELS[l].name], cells, cells.some(Boolean) ? '' : 'none');
    })),
    el('p', { class: 'dim' }, `${game.variant === 'standard' ? '' : `${variant.name}. `}Analyzed with ${variant.engine.name}.`),
    ...(review.opening ? [el('p', { class: 'dim' }, `Opening: ${review.opening}`)] : []),
  );
  $('summary').hidden = false;
  $('report-wait').hidden = true;
}

function renderReview() {
  renderMoves();
  renderReport();
  renderGraph();
  show(ply);
}

function selectTab(name) {
  for (const tab of ['moves', 'report']) {
    const on = tab === name;
    $(`tab-${tab}`).setAttribute('aria-selected', String(on));
    $(`panel-${tab}`).hidden = !on;
  }
  if (name === 'moves') scrollToMove();
}

function renderGraph() {
  const n = review.whiteWins.length - 1;
  const x = i => (i / n) * 1000;
  const y = w => 100 - w;
  const points = review.whiteWins.map((w, i) => `${x(i)},${y(w)}`).join(' ');
  const root = svg('svg', { viewBox: '0 0 1000 100', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Evaluation through the game' },
    svg('rect', { width: 1000, height: 100, fill: '#454b57' }),
    svg('polygon', { points: `0,100 ${points} 1000,100`, fill: '#e4e5e3' }),
    svg('line', { x1: 0, x2: 1000, y1: 50, y2: 50, stroke: '#8a8f9b', 'vector-effect': 'non-scaling-stroke' }),
    svg('line', { id: 'cursor', y1: 0, y2: 100, stroke: '#4b86d8', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }),
    // Zero-length round-capped lines stay round however the graph is stretched.
    ...review.moves.filter(m => m.move.color === orientation[0] && DOTS.has(m.label)).map(m => {
      const [cx, cy] = [x(m.ply), Math.max(5, Math.min(95, y(review.whiteWins[m.ply])))];
      return svg('line', { x1: cx, x2: cx, y1: cy, y2: cy, stroke: LABELS[m.label].color, 'stroke-width': 9, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' });
    }));
  root.addEventListener('click', e => {
    const r = root.getBoundingClientRect();
    go(Math.round(((e.clientX - r.left) / r.width) * n));
  });
  $('graph').replaceChildren(root);
  $('graph').hidden = false;
}

/** The review of the own move on the board; null while the engine is still looking at it. */
function judgeOwn() {
  const steps = own.steps.slice(0, own.index + 1);
  const { boards, fens } = pathOf(played, own.ply, steps);
  const used = fens.slice(own.ply).map((fen, i) => resultFor(boards[own.ply + i], fen));
  // Drawing happens often, a new verdict is only needed for a new result.
  if (own.judged?.used.length !== used.length || own.judged.used.some((u, i) => u !== used[i])) {
    own.judged = { used, m: judgeLast({ played, evals: gameEvals, openings, ply: own.ply, steps, resultOf: fen => resultFor(boards[fens.indexOf(fen)], fen) }) };
  }
  return own.judged.m;
}

function renderCoach() {
  const box = $('coach');
  if (!review) { box.hidden = true; return; }
  box.hidden = false;
  if (ply === 0 && !own) {
    box.replaceChildren(el('div', { class: 'verdict' }, 'Ready'),
      el('p', {}, 'Press Next key moment to jump through this side\'s turning points, or step with the arrow keys.'),
      el('p', {}, 'You can also move the pieces yourself, here and in any other position.'));
    return;
  }
  const m = own ? judgeOwn() : review.moves[ply - 1];
  const joke = own ? null : jokes.get(m);
  const parts = m ? [
    el('div', { class: 'verdict' }, badge(m.label), `${m.move.san}: ${LABELS[m.label].name}`,
      el('span', { class: 'score' }, wonBy(m.after) ?? lostBy(m.after) ?? formatScore(m.whiteAfter))),
    ...(joke?.instead ? [] : [el('p', {}, m.text)]),
    ...(joke ? [el('p', { class: 'joke' }, joke.text)] : []),
  ] : [el('div', { class: 'verdict' }, own.steps[own.index].san), el('p', { class: 'dim' }, 'Looking at this move…')];
  // `before` = the steps between the game's position after `from` moves and the start of the line.
  const lineRow = (title, row, from, before) => el('div', { class: 'line' }, el('span', { class: 'dim' }, title),
    ...row.map(({ san, uci }, i) => el('button', {
      class: preview?.from === from && preview.title === title && preview.index === before.length + i && preview.steps.at(-1).uci === row.at(-1).uci ? 'on' : '',
      'data-uci': uci,
      onclick: () => { stopPlaying(); dropping = null; preview = { ply: from, from, title, steps: [...before, ...row], index: before.length + i }; draw(); guard(); },
    }, san)));
  if (own) {
    parts.push(el('div', { class: 'line' }, el('span', { class: 'dim' }, 'Your line:'), ...own.steps.map(({ san }, i) => el('button', {
      class: !preview && own.index === i ? 'on' : '',
      onclick: () => showOwn(i),
    }, san))));
  }
  if (m) {
    const [from, steps] = own ? [own.ply, own.steps.slice(0, own.index + 1)] : [ply, []];
    if (m.afterShown.length) parts.push(lineRow(`After ${m.move.san}:`, m.afterShown, from, steps));
    if (m.bestShown.length && !wonBy(m.after) && !lostBy(m.after)) {
      parts.push(lineRow(m.afterShown.length ? 'Better:' : m.label === 'best' && !m.isBest ? 'Also good:' : 'Best line:', m.bestShown,
        own ? from : from - 1, steps.slice(0, -1)));
    }
  }
  const buttons = [];
  if (own && !preview) {
    const answer = bestReply();
    buttons.push(el('button', { id: 'answer', onclick: () => playMove(bestReply()), ...(answer ? {} : { disabled: '' }) }, 'Show the answer'));
  }
  if (own && preview) buttons.push(el('button', { onclick: () => showOwn(own.index) }, 'Back to your line'));
  if (own || preview) buttons.push(el('button', { id: 'back', onclick: () => show(ply) }, 'Back to game'));
  if (buttons.length) parts.push(el('div', { class: 'line' }, ...buttons));
  const focused = box.contains(document.activeElement) ? document.activeElement.id : '';
  box.replaceChildren(...parts);
  if (focused) $(focused)?.focus();
}

/** The engine's best move after the last own move, when it is known. */
function bestReply() {
  const chess = boardAt(own);
  return resultFor(chess, chess.fen())?.lines[0].pv[0] ?? null;
}

function showOwn(index) {
  stopPlaying();
  dropping = null;
  preview = null;
  // A new object, because its verdict belongs to one move only.
  own = { ply: own.ply, steps: own.steps, index };
  draw();
  guard();
}

/** Plays a move on the board: the game's own next move goes on with the game, any other one starts or continues a line. */
function playMove(uci) {
  if (!review || !uci) return;
  const line = beside();
  dropping = null;
  if (!line && ply < played.moves.length && uciOf(played.moves[ply]) === uci) { go(ply + 1); return; }
  if (own && !preview && own.steps[own.index + 1]?.uci === uci) { showOwn(own.index + 1); return; }
  stopPlaying();
  const before = line ? line.steps.slice(0, line.index + 1) : [];
  own = { ply: line?.ply ?? ply, steps: [...before, stepOf(boardAt(line), uci)], index: before.length };
  preview = null;
  draw();
  guard();
}

/** A piece was moved on the board; a pawn on the last rank still has to become something. */
function moved(from, to) {
  const choices = movesBetween(boardAt(beside()), from, to);
  if (choices.length < 2) { playMove(choices[0]); return; }
  const close = () => { $('promote').hidden = true; };
  $('promote').replaceChildren(...choices.map(uci => el('button', {
    title: NAME[uci[4]], 'aria-label': `Promote to a ${NAME[uci[4]]}`, onclick: () => { close(); playMove(uci); },
  }, `${GLYPHS[uci[4]]}\uFE0E`)), el('button', { class: 'quiet', onclick: () => { close(); draw(); } }, 'Cancel'));
  $('promote').hidden = false;
  $('promote').dataset.fen = boardAt(beside()).fen();
  $('promote').firstChild.focus();
}

function boardShapes() {
  if (dropping) return dropSquares(boardAt(beside()), dropping).map(orig => ({ orig, brush: 'green' }));
  if (!review || preview || (ply === 0 && !own)) return [];
  const m = own ? judgeOwn() : review.moves[ply - 1];
  if (!m) return [];
  const { symbol, color } = LABELS[m.label];
  const shapes = [{
    orig: m.move.to,
    customSvg: {
      center: 'orig',
      html: `<circle cx="84" cy="16" r="19" fill="${color}" stroke="#fff" stroke-width="2"/><text x="84" y="24" text-anchor="middle" font-size="22" font-weight="800" font-family="system-ui,sans-serif" fill="#fff">${symbol}</text>`,
    },
  }];
  if (!m.isBest && m.label !== 'book' && m.label !== 'best') {
    const best = uciMove(m.bestUci);
    if (best.drop) {
      shapes.push({ orig: best.to, brush: 'green' },
        { orig: best.to, piece: { role: NAME[best.drop], color: m.move.color === 'w' ? 'white' : 'black', scale: 0.7 } });
    } else shapes.push({ orig: best.from, dest: best.to, brush: 'green' });
  }
  return shapes;
}

function draw() {
  const line = beside();
  if (judging && judging.steps !== line?.steps) stopJudging();
  const chess = boardAt(line);
  const last = line ? line.steps[line.index] : ply ? played.moves[ply - 1] : null;
  const fen = line ? last.fen : played.fens[ply];
  const side = chess.turn() === 'w' ? 'white' : 'black';
  if ($('promote').dataset.fen !== fen) $('promote').hidden = true;
  board.set({
    fen, orientation: below(), lastMove: last ? [last.from, last.to] : [], turnColor: side,
    check: /[+#]$/.test(last?.san || ''),
    movable: review ? { color: side, dests: destinations(chess) } : { color: undefined, dests: new Map() },
    drawable: { autoShapes: boardShapes() },
  });

  const known = line && (resultFor(chess, fen) ?? quick.get(fen));
  const score = line ? known && whiteScore(fen, known) : review?.whiteScores[ply];
  // Until a line's position has its score, the bar stays where it was.
  const white = score ? winPercent(score) : line ? parseFloat($('evalfill').style.height) : 50;
  const flipped = below() === 'black';
  $('evalbar').classList.toggle('flipped', flipped);
  $('evalfill').style.height = `${white}%`;
  // The number stands at the end of the side that is better, where there is always room for it.
  $('evaltext').textContent = score ? shortScore(score) : line ? '…' : '';
  $('evaltext').classList.toggle('on-dark', white < 50);
  $('evaltext').classList.toggle('top', (white < 50) !== flipped);
  const cursor = document.getElementById('cursor');
  if (cursor) {
    const cx = (ply / (played.fens.length - 1)) * 1000;
    cursor.setAttribute('x1', cx);
    cursor.setAttribute('x2', cx);
  }
  renderPlayers();
  renderCoach();
  const key = $('key');
  key.disabled = !review || (!player && ply >= played.moves.length);
  key.textContent = player ? '■ Stop' : '▶▶ Next key moment';
}

function stopPlaying() {
  clearInterval(player);
  player = null;
}

/** Plays the game forward and stops at the reviewed side's next Brilliant, Great, Miss, Mistake or Blunder. */
function playToKeyMoment() {
  if (player) { stopPlaying(); draw(); return; }
  if (!review || ply >= played.moves.length) return;
  const target = nextKeyMoment(review.moves, ply, orientation[0]) ?? played.moves.length;
  const step = () => {
    if (ply + 1 >= target) stopPlaying();
    show(ply + 1);
  };
  selectTab('moves');
  player = setInterval(step, 550);
  step();
}

/** Any move the user makes themselves ends the automatic play and brings up the move list. */
function go(n) { stopPlaying(); selectTab('moves'); show(n); }

function show(n) {
  ply = Math.max(0, Math.min(played.moves.length, n));
  preview = null;
  own = null;
  dropping = null;
  $('moves').querySelector('.on')?.classList.remove('on');
  $('moves').querySelector(`[data-ply="${ply}"]`)?.classList.add('on');
  scrollToMove();
  draw();
}

function scrollToMove() {
  const box = $('panel-moves');
  const current = $('moves').querySelector('.on');
  if (!current) { box.scrollTop = 0; return; }
  const [c, b] = [current.getBoundingClientRect(), box.getBoundingClientRect()];
  if (c.top < b.top || c.bottom > b.bottom) box.scrollTop += c.top - b.top - b.height / 2;
}

/** Shows the board, the report, the graph and the move list from one player's side. */
function reviewAs(side) {
  stopPlaying();   // it was heading for the other side's key moment
  orientation = side;
  if (review) { renderReport(); renderGraph(); }
  renderSwitch();
  draw();
}
const flip = () => reviewAs(orientation === 'white' ? 'black' : 'white');

function renderSwitch() {
  $('as').replaceChildren(el('span', { class: 'dim' }, 'Reviewing as'), ...['white', 'black'].map(side => el('button', {
    'aria-pressed': String(side === orientation), onclick: () => { reviewAs(side); $('as').querySelector('[aria-pressed=true]').focus(); },
  }, el('span', { class: `dot ${side[0]}` }), el('span', { class: 'name' }, sideName(side[0])))));
  $('moves').dataset.side = orientation[0];
}

/** One move back or forward: in the user's own line while there is one, otherwise in the game. */
function step(by) {
  if (!own) { go(ply + by); return; }
  const index = own.index + by;
  if (index < 0) go(own.ply);
  else if (index < own.steps.length) showOwn(index);
}

function bindControls() {
  const actions = {
    first: () => go(0), prev: () => step(-1), next: () => step(1), last: () => go(played.moves.length),
    flip, key: playToKeyMoment, retry,
  };
  for (const [id, action] of Object.entries(actions)) $(id).addEventListener('click', action);
  for (const tab of ['moves', 'report']) {
    $(`tab-${tab}`).addEventListener('click', () => selectTab(tab));
  }
  const keys = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'first', End: 'last', f: 'flip', F: 'flip', k: 'key', K: 'key' };
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT' || !keys[e.key]) return;
    e.preventDefault();
    actions[keys[e.key]]();
  });
  $('depth').append(...levelsOf(variant).map(l => el('option', { value: l.id }, l.name)));
  $('depth').value = String(level.id);
  $('depth').addEventListener('change', e => {
    level = levelFor(variant, Number(e.target.value));
    chosen = true;
    $('depth-note').hidden = true;
    e.target.blur();   // so the arrow keys step through moves again
    chrome.storage.local.set({ level: level.id });
    restart();
  });
}

async function start() {
  const key = location.hash.slice(1);
  game = (await chrome.storage.session.get(key))[key];
  if (game?.finished !== true) {
    $('progress-text').textContent = 'This review is no longer available. Open the finished game and click Review game again.';
    $('bar').hidden = true;
    return;
  }
  variant = variantOf(game);
  played = replay(game);
  openings = variant.book ? await (await fetch(variant.book)).json() : {};
  const saved = await chrome.storage.local.get('level');
  chosen = saved.level !== undefined;
  level = levelFor(variant, saved.level ?? DEFAULT_LEVEL);
  orientation = game.orientation;
  document.title = `${game.white.name} vs ${game.black.name} · Game review`;
  if (game.variant !== 'standard') document.querySelector('h1').textContent = `${variant.name} review`;
  $('source').href = game.url;
  board = Chessground($('board'), { fen: played.fens[0], orientation: below(), coordinates: true, animation: { duration: 180 },
    movable: { free: false, color: undefined, rookCastle: false, events: { after: moved } },
    premovable: { enabled: false }, drawable: { enabled: false },
  });
  // Dropping a piece from the hand takes two clicks: the piece, then the square.
  for (const type of ['mousedown', 'touchstart']) {
    $('board').addEventListener(type, e => {
      if (!dropping) return;
      e.preventDefault();
      e.stopPropagation();
      const { clientX, clientY } = e.touches?.[0] ?? e;
      const square = board.getKeyAtDomPos([clientX, clientY]);
      if (dropSquares(boardAt(beside()), dropping).includes(square)) playMove(`${dropping.toUpperCase()}@${square}`);
      else { dropping = null; draw(); }
    }, { capture: true, passive: false });
  }
  bindControls();
  renderSwitch();
  watchTabs();
  startTips();
  restart();
}

start().catch(e => { $('progress-text').textContent = `Could not open this game: ${e.message}`; console.error(e); });
