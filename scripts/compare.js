// node scripts/compare.js [seeds] : the three cosmologies through the default cut and heal.
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld } from '../src/sim/world.js';
import { sample } from '../src/sim/metrics.js';

const seeds = Number(process.argv[2] || 5);
console.log('cosmology,split,seed,distinct_before,flips_during_cut,available_during_cut,distinct_during_cut,distinct_after,violations');
for (const [name, splitBrain] of [['gossip', false], ['raft', false], ['raft', true], ['paxos', false], ['paxos', true], ['pbft', false]]) {
  for (let s = 1; s <= seeds; s++) {
    const world = createWorld(makeConfig({ seed: `run-${s}`, protocol: { name, splitBrain } }));
    const until = (tick) => { while (world.tick < tick) tickWorld(world); return sample(world, 0); };
    const before = until(3000);
    const during = until(9000);
    const after = until(12000);
    const d = (x) => x.laws[0].distinct;
    console.log([name, splitBrain, s, d(before), during.flips - before.flips, during.availability.toFixed(2), d(during), d(after), world.violations].join(','));
  }
}
