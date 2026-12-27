// npm run score               compares our labels with Chess.com's, and with the last accepted rules
// npm run score -- --accept   makes the current rules the accepted ones
import { readFileSync, writeFileSync } from 'node:fs';
import { GROUPS, regressions, score } from '../test/score.js';

const file = new URL('../test/fixtures/accepted-score.json', import.meta.url);
const accept = process.argv.includes('--accept');
const now = score();
let accepted = now;
try { accepted = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT' || !accept) throw e; }

const change = (n, old) => (n === old ? `${n}` : `${old} -> ${n}`);
for (const group of GROUPS) {
  const { countsOff, ...labels } = Object.fromEntries(Object.entries(now[group].totals).map(([name, t]) =>
    [name, Object.fromEntries(Object.entries(t).map(([kind, n]) => [kind, change(n, accepted[group].totals[name][kind])]))]));
  console.log(`\n${group}`);
  console.table(labels);
  if (!countsOff) continue;
  console.log('How far our number of moves per label is from the tables of Chess.com, for both players:');
  console.table(countsOff);
}
const [before, after] = [accepted, now].map(s => new Set(s.study.differences));
for (const d of before) if (!after.has(d)) console.log(`no longer: ${d}`);
for (const d of after) if (!before.has(d)) console.log(`new:       ${d}`);
const worse = regressions(now, accepted);
console.log(worse.length ? `\nWorse than the accepted rules:\n  ${worse.join('\n  ')}` : '\nNothing is worse than the accepted rules.');
if (accept) {
  writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`);
  console.log('Saved as the accepted rules.');
}
