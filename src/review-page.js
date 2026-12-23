// The review page: runs the guard, then the engine, then shows the result.
import { Chessground } from './vendor/chessground.min.js';
import { findBlockers, SITE_PATTERNS } from './core/guard.js';
import { analysePositions } from './core/engine.js';
import { buildReview, finalPosition, replay } from './core/review.js';
import { formatScore } from './core/score.js';
import { LABELS } from './core/classify.js';
import { nextKeyMoment } from './core/key-moments.js';

const { parseUrl } = globalThis.OCR_SITES;
const $ = id => document.getElementById(id);
const WORKERS = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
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

let game, played, openings, board;
let evals = [];
let review = null;
let ply = 0;
let preview = null;        // {fens, sans, index} while looking at the engine's line
let orientation = 'white';
let depth = 14;
let player = null;         // timer while playing to the next key moment

// ---------- fair-play guard and analysis ----------

let run = null;            // AbortController of the running analysis
let guardTurn = 0;

function stopEngine() { run?.abort(); run = null; }

async function guard() {
  const turn = ++guardTurn;
  let blockers;
  try { blockers = await findBlockers(chrome, parseUrl); } catch { blockers = [{ kind: 'unclear' }]; }
  if (turn !== guardTurn) return;   // a newer check is on its way
  if (blockers.length) {
    stopEngine();
    showBlocked(blockers);
  } else {
    $('blocked').hidden = true;
    if (!review && !run) analyse();
  }
}

function showBlocked(blockers) {
  stopPlaying();
  const kinds = new Set(blockers.map(b => b.kind));
  const live = kinds.has('live');
  $('blocked').hidden = false;
  $('blocked-title').textContent = live ? 'Paused: a game is in progress'
    : kinds.has('permission') ? 'Site access needed' : 'Paused: checking an open game tab';
  $('blocked-text').textContent = live
    ? 'To keep things fair, reviews stay off while a live game or the play page is open in any tab. This continues by itself when the game is over or the tab is closed.'
    : kinds.has('permission')
      ? 'Without access to lichess.org and chess.com, the extension cannot check that you are not in the middle of a game.'
      : 'This tab did not confirm that its game is over. Open it and reload the page, or close it.';
  $('blocked-tabs').replaceChildren(...blockers.map(b => (b.kind === 'permission'
    ? el('button', { onclick: () => chrome.permissions.request({ origins: SITE_PATTERNS }).then(guard) }, 'Allow access')
    : b.tabId === undefined ? '' : el('button', { onclick: () => chrome.tabs.update(b.tabId, { active: true }) }, `Go to: ${b.title || 'game tab'}`))));
}

async function analyse() {
  const mine = new AbortController();
  run = mine;
  $('progress').hidden = false;
  const jobs = played.fens.map((fen, index) => ({ fen, index })).filter(j => !evals[j.index]);
  const progress = () => {
    const done = evals.filter(Boolean).length;
    $('bar').value = done / played.fens.length;
    $('progress-text').textContent = `Analyzing position ${done} of ${played.fens.length}…`;
  };
  progress();
  try {
    const finished = await analysePositions(jobs, {
      depth, workers: WORKERS, signal: mine.signal,
      createWorker: () => new Worker('vendor/stockfish/stockfish-19-lite-single.js'),
      onResult: (i, r) => { evals[i] = r; progress(); },
    });
    if (!finished || run !== mine) return;
    review = buildReview(played, evals, openings);
    $('progress').hidden = true;
    renderReview();
  } catch (e) {
    if (run !== mine) return;
    $('progress-text').textContent = `The analysis failed: ${e.message}`;
    console.error(e);
  }
}

function restart() {
  stopPlaying();
  stopEngine();
  review = null;
  preview = null;
  evals = played.fens.map(finalPosition);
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

function renderPlayers() {
  const sofar = review?.accuracyAt(ply);
  const fill = (node, color) => {
    const p = color === 'w' ? game.white : game.black;
    node.replaceChildren(
      el('span', { class: `dot ${color}` }),
      el('span', { class: 'name' }, `${p.title ? `${p.title} ` : ''}${p.name}`),
      el('span', { class: 'dim' }, p.rating ? `${p.rating}` : ''),
      ...(sofar ? [el('span', { class: 'sofar', title: 'Accuracy counting only the moves up to this position' },
        'Accuracy so far ', el('b', {}, percent(sofar[color])))] : []),
    );
  };
  fill($('top-player'), orientation === 'white' ? 'b' : 'w');
  fill($('bottom-player'), orientation === 'white' ? 'w' : 'b');
}

function renderMoves() {
  const box = $('moves');
  const rows = [];
  const [, turn, , , , number] = played.fens[0].split(' ');
  let n = +number;
  played.moves.forEach((m, i) => {
    if (m.color === 'w' || i === 0) rows.push(el('span', { class: 'no' }, `${n}.`));
    if (i === 0 && turn === 'b') rows.push(el('span', { class: 'dim' }, '…'));
    const label = review?.moves[i].label;
    rows.push(el('button', { 'data-ply': i + 1, onclick: () => go(i + 1), 'aria-label': `${m.san}${label ? `, ${LABELS[label].name}` : ''}` },
      ...(label ? [badge(label, true)] : []), m.san));
    if (m.color === 'b') n++;
  });
  box.replaceChildren(...rows);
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
    el('table', {}, head('Moves'), ...Object.keys(LABELS).map(l => {
      const cells = [us, them].map(c => review.counts[c][l]);
      return row([badge(l, true), LABELS[l].name], cells, cells.some(Boolean) ? '' : 'none');
    })),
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
    ...review.moves.filter(m => DOTS.has(m.label)).map(m => {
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

function renderCoach() {
  const box = $('coach');
  if (!review) { box.hidden = true; return; }
  box.hidden = false;
  if (ply === 0) {
    box.replaceChildren(el('div', { class: 'verdict' }, 'Ready'),
      el('p', {}, 'Press Next key moment to jump through the turning points, or step with the arrow keys.'));
    return;
  }
  const m = review.moves[ply - 1];
  const parts = [
    el('div', { class: 'verdict' }, badge(m.label), `${m.move.san}: ${LABELS[m.label].name}`,
      el('span', { class: 'score' }, m.after.isCheckmate() ? 'Checkmate' : formatScore(m.whiteAfter))),
    el('p', {}, m.text),
  ];
  if (m.bestLineSan.length && !m.after.isCheckmate()) {
    parts.push(el('div', { class: 'line' }, el('span', { class: 'dim' }, 'Best line:'),
      ...m.bestLineSan.map((san, i) => el('button', {
        class: preview?.index === i ? 'on' : '',
        onclick: () => { stopPlaying(); preview = { index: i }; draw(); },
      }, san)),
      ...(preview ? [el('button', { onclick: () => { preview = null; draw(); } }, 'Back to game')] : [])));
  }
  box.replaceChildren(...parts);
}

function boardShapes() {
  if (!review || ply === 0 || preview) return [];
  const m = review.moves[ply - 1];
  const { symbol, color } = LABELS[m.label];
  const shapes = [{
    orig: m.move.to,
    customSvg: {
      center: 'orig',
      html: `<circle cx="84" cy="16" r="19" fill="${color}" stroke="#fff" stroke-width="2"/><text x="84" y="24" text-anchor="middle" font-size="22" font-weight="800" font-family="system-ui,sans-serif" fill="#fff">${symbol}</text>`,
    },
  }];
  if (!m.isBest && m.label !== 'book') {
    shapes.push({ orig: m.bestUci.slice(0, 2), dest: m.bestUci.slice(2, 4), brush: 'green' });
  }
  return shapes;
}

function draw() {
  const m = ply ? played.moves[ply - 1] : null;
  let fen = played.fens[ply];
  let lastMove = m ? [m.from, m.to] : [];
  if (preview) {
    const r = review.moves[ply - 1];
    fen = r.bestLineFens[preview.index];
    const uci = r.bestLine[preview.index];
    lastMove = [uci.slice(0, 2), uci.slice(2, 4)];
  }
  const san = preview ? review.moves[ply - 1].bestLineSan[preview.index] : m?.san;
  board.set({
    fen, orientation, lastMove, turnColor: fen.split(' ')[1] === 'w' ? 'white' : 'black',
    check: /[+#]$/.test(san || ''),
    drawable: { autoShapes: boardShapes() },
  });

  const score = review?.whiteScores[ply];
  const white = review ? review.whiteWins[ply] : 50;
  $('evalbar').classList.toggle('flipped', orientation === 'black');
  $('evalfill').style.height = `${white}%`;
  $('evaltext').textContent = score && !preview ? formatScore(score).replace(/^[+-]/, '') : '';
  $('evaltext').classList.toggle('on-dark', orientation === 'white' ? white < 6 : white < 94);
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

/** Plays the game forward and stops at the next Brilliant, Great, Miss, Mistake or Blunder. */
function playToKeyMoment() {
  if (player) { stopPlaying(); draw(); return; }
  if (!review || ply >= played.moves.length) return;
  const target = nextKeyMoment(review.moves, ply) ?? played.moves.length;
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

function flip() {
  orientation = orientation === 'white' ? 'black' : 'white';
  if (review) renderReport();
  draw();
}

function bindControls() {
  const actions = {
    first: () => go(0), prev: () => go(ply - 1), next: () => go(ply + 1), last: () => go(played.moves.length),
    flip, key: playToKeyMoment,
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
  $('depth').value = String(depth);
  $('depth').addEventListener('change', e => {
    depth = Number(e.target.value);
    e.target.blur();   // so the arrow keys step through moves again
    chrome.storage.local.set({ depth });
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
  played = replay(game);
  openings = await (await fetch('data/openings.json')).json();
  depth = (await chrome.storage.local.get('depth')).depth || depth;
  orientation = game.orientation;
  document.title = `${game.white.name} vs ${game.black.name} · Game review`;
  $('source').href = game.url;
  board = Chessground($('board'), { fen: played.fens[0], orientation, viewOnly: true, coordinates: true, animation: { duration: 180 } });
  bindControls();
  watchTabs();
  restart();
}

start().catch(e => { $('progress-text').textContent = `Could not open this game: ${e.message}`; console.error(e); });
