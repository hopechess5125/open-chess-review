// Decides whether this computer is fast enough for the default depth, from the first few positions of a review.

/** A review that would take longer than this drops to Fast, unless the user chose the depth. */
export const PATIENCE_MS = 60000;
/** When a computer is too slow to finish even the first positions, decide by then. */
export const DECIDE_MS = 10000;

/** The same jobs with `count` of them, spread over the whole game, moved to the front: openings alone say little. */
export function sampleFirst(jobs, count) {
  if (jobs.length <= count) return jobs;
  const picked = new Set(Array.from({ length: count }, (_, i) => Math.floor(((i + 0.5) * jobs.length) / count)));
  return [...jobs.filter((_, i) => picked.has(i)), ...jobs.filter((_, i) => !picked.has(i))];
}

/** Expected time for all positions; the ones still being searched count as half done. */
export const projectedMs = ({ elapsed, done, running, total }) => (elapsed * total) / (done + running / 2);

/** "4 minutes", for a time that is too long. */
export function roughly(ms) {
  const minutes = Math.round(ms / 60000);
  return minutes <= 1 ? 'over a minute' : `about ${minutes} minutes`;
}
