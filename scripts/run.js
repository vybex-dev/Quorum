// Headless runner: node scripts/run.js [seeds]   -> CSV on stdout
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld } from '../src/sim/world.js';
import { lawStats } from '../src/sim/metrics.js';
import { computeRifts } from '../src/sim/rifts.js';

const seeds = Number(process.argv[2] || 10);
console.log('rule,seed,gravity_mean,gravity_top,gravity_share,gravity_distinct,balls_moving,rift_length');
for (const rule of ['plurality', 'median']) {
  for (let s = 1; s <= seeds; s++) {
    const world = createWorld(makeConfig({ seed: `run-${s}`, protocol: { rule } }));
    for (let i = 0; i < 5000; i++) tickWorld(world);
    const g = lawStats(world.agents.committed[0]);
    const moving = world.objects.filter((o) => Math.hypot(o.vx, o.vy) > 30).length;
    const rifts = computeRifts(world.field, world.agents.committed, world.laws, world.config.rifts.weights);
    console.log([rule, s, g.mean.toFixed(1), g.top, g.share.toFixed(2), g.distinct, moving, rifts.length].join(','));
  }
}
