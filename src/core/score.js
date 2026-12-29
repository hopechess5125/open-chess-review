// Evaluation maths. Scores are {cp} or {mate}, from one side's point of view.
const CEILING = 1000;

/** One number for any score; mate counts as the ceiling, as Lichess does. */
export function toCp(score) {
  if (score.mate !== undefined) return score.mate > 0 ? CEILING : -CEILING;
  return Math.max(-CEILING, Math.min(CEILING, score.cp));
}

export const negate = s => (s.mate !== undefined ? { mate: s.mate === 0 ? 1 : -s.mate } : { cp: -s.cp });

/** Winning chances, 0-100 (Lichess' published model). */
export const winPercent = score => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * toCp(score))) - 1);

/** Accuracy of a single move from winning chances before and after it. */
export function moveAccuracy(before, after) {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, raw));
}

const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
const deviation = xs => { const m = mean(xs); return Math.sqrt(mean(xs.map(x => (x - m) ** 2))); };

/**
 * Whole-game accuracy per side (Lichess' published method): moves played in sharp
 * phases weigh more, and one terrible move is not averaged away.
 * whiteWins = White's winning chances for every position, start included.
 */
export function gameAccuracy(whiteWins, firstMover = 'w') {
  const moves = whiteWins.length - 1;
  const size = Math.max(2, Math.min(8, Math.floor(moves / 10)));
  const windows = [];
  for (let i = 0; i < Math.min(size, whiteWins.length) - 2; i++) windows.push(whiteWins.slice(0, size));
  for (let i = 0; i + size <= whiteWins.length; i++) windows.push(whiteWins.slice(i, i + size));
  const weights = windows.map(w => Math.max(0.5, Math.min(12, deviation(w))));
  const sides = { w: [], b: [] };
  for (let i = 0; i < moves; i++) {
    const color = (i % 2 === 0) === (firstMover === 'w') ? 'w' : 'b';
    const [a, b] = [whiteWins[i], whiteWins[i + 1]];
    const accuracy = color === 'w' ? moveAccuracy(a, b) : moveAccuracy(100 - a, 100 - b);
    sides[color].push({ accuracy, weight: weights[i] ?? 0.5 });
  }
  const total = list => {
    if (!list.length) return null;
    const weighted = list.reduce((s, m) => s + m.accuracy * m.weight, 0) / list.reduce((s, m) => s + m.weight, 0);
    const harmonic = list.length / list.reduce((s, m) => s + 1 / Math.max(1, m.accuracy), 0);
    return (weighted + harmonic) / 2;
  };
  return { w: total(sides.w), b: total(sides.b) };
}

/** "+1.3", "-0.4", "M5", "-M2". */
export function formatScore(score) {
  if (score.mate !== undefined) return score.mate === 0 ? '#' : `${score.mate < 0 ? '-' : ''}M${Math.abs(score.mate)}`;
  const v = score.cp / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

/** The same for the narrow evaluation bar: "-10" instead of "-10.1". */
export const shortScore = score => formatScore(score).replace(/(\d\d)\.\d$/, '$1');
