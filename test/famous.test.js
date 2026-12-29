// Our labels in famous games, from saved engine results, so a change to the rules shows at once what it does.
// Changed on purpose? Run `node scripts/save-games.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { famous, marksOf, nameOf, reviewSaved } from './helpers.js';

for (const [name, game] of Object.entries(famous)) {
  test(`labels in ${name}`, () => {
    const r = reviewSaved(game);
    assert.deepEqual(marksOf(r), game.marks);
    for (const m of r.moves) assert.doesNotMatch(m.text, /undefined|null|NaN|\.\./, m.text);
  });
}

test('the most famous sacrifices are Brilliant', () => {
  for (const [name, move] of [
    ['Reti - Tartakower, Vienna 1910', '9.Qd8+'], ['Anderssen - Dufresne, Berlin 1852', '21.Qxd7+'],
    ['Byrne - Fischer, New York 1956', '11...Na4'], ['Deep Blue - Kasparov, New York 1997, game 6', '8.Nxe6'],
    ['Kasparov - Topalov, Wijk aan Zee 1999', '24.Rxd4'],
  ]) assert.equal(reviewSaved(famous[name]).moves.find(m => nameOf(m) === move).label, 'brilliant', move);
});
