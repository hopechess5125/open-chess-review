import test from 'node:test';
import assert from 'node:assert/strict';
import { famous, nameOf, reviewGame, reviewSaved } from './helpers.js';
import { CAUSES, KEEP_GAMES, MIN_GAMES, addRecord, causeOf, gameRecord, lessons, trends } from '../src/core/improve.js';

// What the explanation says when it names each cause.
const WORDING = {
  reply: / allows /, loose: /stops protecting|ignores the threat|leaves the|puts the/, chance: /misses the chance|slip away|wrong piece/,
  safety: /castle|castling|loosens|development|developing|doubled|loses time|chased around/, slip: /evaluation goes from/, quiet: /evaluation goes from/,
};
const EXAMPLES = [
  ['Christiansen - Karpov, Wijk aan Zee 1993', '11...Bd6', 'reply'],
  ['Anderssen - Kieseritzky, London 1851', '19.e5', 'chance'],
  ['Anderssen - Kieseritzky, London 1851', '7...Nh5', 'safety'],
  ['Anderssen - Dufresne, Berlin 1852', '17.Nf6+', 'slip'],
  ['Byrne - Fischer, New York 1956', '18.Bxb6', 'quiet'],
];
for (const [game, name, cause] of EXAMPLES) {
  test(`${name} (${game}) is grouped as "${CAUSES[cause].name}"`, () => {
    const m = reviewSaved(famous[game]).moves.find(x => nameOf(x) === name);
    assert.equal(causeOf(m), cause);
    assert.match(m.text, WORDING[cause]);
  });
}
test('leaving a piece where it can be taken has its own group', async () => {
  const m = (await reviewGame({ moves: 'e4 e5 Nf3 Nc6 Bc4 Qg5 Nxg5'.split(' ') })).moves[5];
  assert.equal(causeOf(m), 'loose');
  assert.match(m.text, WORDING.loose);
  assert.deepEqual([...EXAMPLES.map(e => e[2]), 'loose'].sort(), Object.keys(CAUSES).sort(), 'every cause has an example');
});

test('every serious mistake is grouped once, and the saved counts agree', () => {
  for (const id of Object.keys(famous)) {
    const r = reviewSaved(famous[id]);
    for (const color of ['w', 'b']) {
      const expected = r.counts[color].mistake + r.counts[color].miss + r.counts[color].blunder;
      const groups = lessons(r, color);
      const record = gameRecord(r, color, id);
      const total = o => Object.values(o).reduce((a, b) => a + b, 0);
      assert.equal(new Set(groups.flatMap(g => g.moves)).size, expected);
      assert.equal(total(record.causes), expected);
      assert.equal(Object.values(record.phases).reduce((s, p) => s + p.mistakes, 0), expected);
      assert.equal(Object.values(record.phases).reduce((s, p) => s + p.moves, 0), r.moves.filter(m => m.move.color === color).length);
      const unclear = groups.findIndex(g => g.cause === 'quiet');
      assert.ok(unclear < 0 || unclear === groups.length - 1, 'unclear moves come last');
    }
  }
});

const record = (id, causes = {}, middle = [20, 0], opening = [15, 0]) => ({
  id, ahead: 0, causes, phases: { Opening: { moves: opening[0], mistakes: opening[1] }, Middlegame: { moves: middle[0], mistakes: middle[1] } },
});

test('reviewing a game again replaces it, and only the latest games are kept', () => {
  let list = [];
  for (let i = 0; i < KEEP_GAMES + 3; i++) list = addRecord(list, record(`g${i}`));
  assert.equal(list.length, KEEP_GAMES);
  assert.equal(list[0].id, 'g3');
  list = addRecord(list, record('g10', { slip: 2 }));
  assert.equal(list.length, KEEP_GAMES);
  assert.equal(list.find(r => r.id === 'g10').causes.slip, 2);
});

test('patterns wait for enough games and never lead with the unclear moves', () => {
  const list = Array.from({ length: MIN_GAMES }, (_, i) => record(`g${i}`, { quiet: 3, loose: 1 }, [20, 3], [15, 1]));
  assert.equal(trends(list.slice(1)), null);
  const t = trends(list);
  assert.deepEqual(t.causes, [{ cause: 'loose', count: MIN_GAMES }, { cause: 'quiet', count: 3 * MIN_GAMES }]);
  assert.equal(t.total, 4 * MIN_GAMES);
  assert.equal(t.weakest, 'Middlegame');
  assert.equal(trends(list.map(r => ({ ...r, phases: { Middlegame: r.phases.Middlegame } }))).weakest, null, 'nothing to compare with');
});
