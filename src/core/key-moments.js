// Moves worth stopping at when playing through a game.
export const KEY_LABELS = new Set(['brilliant', 'great', 'miss', 'mistake', 'blunder']);

/** Number of the next key move by `color` ('w' or 'b') after `ply`; null when there is none. */
export const nextKeyMoment = (moves, ply, color) => moves.find(m => m.ply > ply && m.move.color === color && KEY_LABELS.has(m.label))?.ply ?? null;
