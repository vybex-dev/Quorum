// Headless runner: node scripts/run.js [seeds]   -> CSV on stdout
// gap = difference between the mean committed gravity level of the west and east halves.
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld } from '../src/sim/world.js';
import { sample } from '../src/sim/metrics.js';
import { computeRifts } from '../src/sim/rifts.js';

const seeds = Number(process.argv[2] || 10);
const AT = [3000, 9000, 9600, 12000]; // before cut, before heal, soon after heal, later
console.log('rule,seed,' + AT.map((t) => `gap_${t},domains_${t},rift_${t}`).join(','));
for (const rule of ['plurality', 'median']) {
  for (let s = 1; s <= seeds; s++) {
    const world = createWorld(makeConfig({ seed: `run-${s}`, protocol: { rule } }));
    const row = [rule, s];
    for (const tick of AT) {
      while (world.tick < tick) tickWorld(world);
      const rifts = computeRifts(world.field, world.agents.committed, world.laws, world.config.rifts.weights);
      const g = sample(world, rifts.length).laws[0];
      row.push(Math.abs(g.west - g.east).toFixed(1), g.domains, rifts.length);
    }
    console.log(row.join(','));
  }
}
