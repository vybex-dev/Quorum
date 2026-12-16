// node scripts/liars.js [seeds] : PBFT cosmology with a growing share of liars (experiment E3), CSV on stdout.
// broken = nothing new was committed in the second half of the run, or two values were chosen for one entry.
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld } from '../src/sim/world.js';

const seeds = Number(process.argv[2] || 5);
const STEPS = 1500; // protocol steps; the second half is the measurement window
const liars = [0, 20, 40, 50, 60, 64, 65, 66, 67, 68, 70, 80, 100]; // of 200 agents
console.log('liars,liar_share,seed,entries,entries_late,max_view,violations,honest_distinct,broken');
for (const count of liars) {
  for (let s = 1; s <= seeds; s++) {
    const world = createWorld(makeConfig({ seed: `run-${s}`, events: [], protocol: { name: 'pbft' }, agents: { liarRatio: count / 200 } }));
    const entries = () => Math.max(...world.protocol.applied());
    for (let t = 0; t < (STEPS / 2) * 6; t++) tickWorld(world);
    const half = entries();
    for (let t = 0; t < (STEPS / 2) * 6; t++) tickWorld(world);
    const honest = [...world.agents.x.keys()].filter((i) => world.agents.honest[i]);
    const distinct = new Set(honest.map((i) => `${world.agents.committed[0][i]},${world.agents.committed[1][i]}`)).size;
    const late = entries() - half;
    console.log([count, (count / 200).toFixed(3), s, entries(), late, Math.max(...world.protocol.views()), world.violations, distinct, late === 0 || world.violations > 0 ? 1 : 0].join(','));
  }
}
