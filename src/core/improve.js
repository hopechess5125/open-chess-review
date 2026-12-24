// "What you can improve": groups serious mistakes by cause, for one game and across saved games.

/** Causes in the order used to break ties. The last one is never presented as a weakness. */
export const CAUSES = {
  slip: { name: 'Let a winning position slip', tip: 'When you are ahead, ask first what your opponent wants. A calm move that stops it is enough.' },
  reply: { name: 'Missed what the opponent could do next', tip: 'Before you commit, look at their checks, captures and threats after your move.' },
  loose: { name: 'Left something unprotected', tip: 'Check what is under attack, and what the piece you are moving was protecting.' },
  chance: { name: 'Missed your own chance', tip: 'Look at your own checks and captures before settling on a quiet move.' },
  safety: { name: 'King safety, development or pawns', tip: 'Pawn moves and lost castling rights cannot be taken back, so give them an extra look.' },
  quiet: { name: 'No single clear cause', tip: 'Quiet moves where the engine preferred something else. Its best line shows what.' },
};
export const KEEP_GAMES = 30;   // saved games per player
export const MIN_GAMES = 5;     // fewer than this says nothing about habits
export const AHEAD = 70;        // winning chances that count as clearly ahead
const PHASE_MIN_MOVES = 60;     // moves needed before a phase is compared with the others
const PHASE_MIN_MISTAKES = 3;

const SERIOUS = new Set(['mistake', 'miss', 'blunder']);
const order = Object.keys(CAUSES);

const serious = (review, color) => review.moves.filter(m => m.move.color === color && SERIOUS.has(m.label));
const sumOf = xs => xs.reduce((a, b) => a + b, 0);

/** The explanation's own cause, so the two can never disagree. */
export const causeOf = m => m.flaw?.cause ?? (m.winBefore >= AHEAD ? 'slip' : 'quiet');

export const phaseOf = (review, ply) =>
  review.phases.find(p => p.from !== null && ply > p.from && ply <= p.to)?.name ?? 'Opening';

/** One side's serious mistakes in this game: [{cause, moves, loss}], costliest first. */
export function lessons(review, color) {
  const groups = {};
  for (const m of serious(review, color)) {
    const cause = causeOf(m);
    const g = groups[cause] ??= { cause, moves: [], loss: 0 };
    g.moves.push(m);
    g.loss += m.loss;
  }
  return Object.values(groups).sort((a, b) => (a.cause === 'quiet') - (b.cause === 'quiet') || b.loss - a.loss);
}

/** The counts kept for one game; no moves and no names. */
export function gameRecord(review, color, id) {
  const record = { id, ahead: 0, causes: {}, phases: {} };
  for (const m of review.moves.filter(x => x.move.color === color)) {
    const phase = record.phases[phaseOf(review, m.ply)] ??= { moves: 0, mistakes: 0 };
    phase.moves++;
    if (!SERIOUS.has(m.label)) continue;
    phase.mistakes++;
    const cause = causeOf(m);
    record.causes[cause] = (record.causes[cause] || 0) + 1;
    if (m.winBefore >= AHEAD) record.ahead++;
  }
  return record;
}

/** Adds a game, or replaces it when it was reviewed before; keeps the latest ones. */
export function addRecord(records, record) {
  const i = records.findIndex(r => r.id === record.id);
  return (i < 0 ? [...records, record] : records.with(i, record)).slice(-KEEP_GAMES);
}

/** What the saved games have in common; null while there are too few. */
export function trends(records) {
  if (records.length < MIN_GAMES) return null;
  const causes = order.map(cause => ({ cause, count: sumOf(records.map(r => r.causes[cause] || 0)) }))
    .filter(c => c.count)
    .sort((a, b) => (a.cause === 'quiet') - (b.cause === 'quiet') || b.count - a.count);
  const phases = ['Opening', 'Middlegame', 'Endgame'].map(name => {
    const moves = sumOf(records.map(r => r.phases[name]?.moves || 0));
    const mistakes = sumOf(records.map(r => r.phases[name]?.mistakes || 0));
    return { name, moves, mistakes, rate: moves ? (100 * mistakes) / moves : null };
  });
  const comparable = phases.filter(p => p.moves >= PHASE_MIN_MOVES).sort((a, b) => b.rate - a.rate);
  const weakest = comparable.length > 1 && comparable[0].mistakes >= PHASE_MIN_MISTAKES && comparable[0].rate > comparable[1].rate
    ? comparable[0].name : null;
  return { games: records.length, total: sumOf(causes.map(c => c.count)), ahead: sumOf(records.map(r => r.ahead)), causes, phases, weakest };
}
