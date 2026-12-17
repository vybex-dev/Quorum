// Runs the JavaScript simulation and writes the state hashes the Rust core must reproduce.
// Usage: node core/scripts/reference.mjs > core/tests/reference.txt
// One case per line:  name | params (comma separated) | seed | inputs | checkpoints
//   inputs:      tick:kick  tick:whisper:agent:law:level  tick:cut:x  tick:heal   (space separated)
//   checkpoints: tick:hash:riftLength:discreteHash   (space separated, hashes as 8 hex digits)
//   exactUntil:  tick of the first object collapse. A collapse draws a Gaussian with log and cos, and V8's versions differ from
//                the pure-Rust libm in the last bit for about 2% of arguments, so object floats are compared exactly only before it.
//                The discrete hash (beliefs, committed values, stability, vote history, vote stream: everything the consensus depends on)
//                does not depend on objects and is compared at every checkpoint.
import { makeConfig } from '../../src/sim/config.js';
import { createWorld, tickWorld, replayInput } from '../../src/sim/world.js';
import { stateHash } from '../../src/sim/metrics.js';
import { computeRifts } from '../../src/sim/rifts.js';
import { toParams } from '../../src/sim/wasm-params.js';

const g = (o = {}) => ({ ...o, protocol: { name: 'gossip', ...(o.protocol || {}) } });
const cases = [
  ['default', g(), 'quorum-0001', [], [1, 6, 7, 100, 1000, 3000, 3001, 5000, 9000, 9001, 9600]],
  ['other-seed-median', g({ protocol: { rule: 'median' } }), 'seed-two', [], [6, 600, 3001, 9600]],
  ['knn-300', g({ agents: { count: 300 }, network: { topology: 'knn' } }), 'knn', [], [6, 1200, 4000]],
  ['clustered-300', g({ agents: { count: 300 }, network: { topology: 'clustered' } }), 'clu', [], [6, 1200, 4000]],
  ['islands-300', g({ agents: { count: 300 }, network: { topology: 'islands' } }), 'isl', [], [6, 1200, 4000]],
  ['noisy', g({ network: { drop: 0.1 }, protocol: { sample: 0, mutation: 0.02 }, agents: { zealotRatio: 0.1 } }), 'noise', [], [6, 900, 4000]],
  ['liars', g({ agents: { liarRatio: 0.2 } }), 'liar', [], [6, 900, 3100]],
  ['inputs', g({ events: [] }), 'in', [{ tick: 100, type: 'kick' }, { tick: 500, type: 'whisper', agent: 7, law: 1, level: 3 },
    { tick: 700, type: 'partition', cut: { x: 400 } }, { tick: 2000, type: 'heal' }], [99, 101, 501, 700, 701, 2000, 2400, 3000]],
  // Every cell is watched, so nothing ever collapses and the objects (gravity, friction, speed limit, collisions, walls, kicks) must match exactly.
  ['watched', g({ agents: { count: 600, observerRatio: 1 }, objects: { count: 40 } }), 'watch', [{ tick: 100, type: 'kick' }, { tick: 3500, type: 'kick' }], [6, 600, 3001, 6000, 9600]],
  ['no-objects-1000', g({ agents: { count: 1000 }, objects: { count: 0 } }), 'big', [], [6, 1200, 3600]],
];

function discreteHash(world) {
  let h = 0x811c9dc5;
  const feed = (typed) => { for (const b of new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength)) h = Math.imul(h ^ b, 0x01000193) >>> 0; };
  const { agents, history } = world;
  [...agents.belief, ...agents.committed, ...agents.stable, ...history.flat()].forEach(feed);
  feed(Uint32Array.from([world.tick, world.whisperReadyAt, ...world.rng.state()]));
  return h.toString(16).padStart(8, '0');
}

const text = (i) => (i.type === 'kick' ? `${i.tick}:kick` : i.type === 'whisper' ? `${i.tick}:whisper:${i.agent}:${i.law}:${i.level}`
  : i.type === 'partition' ? `${i.tick}:cut:${i.cut.x}` : `${i.tick}:heal`);

for (const [name, overrides, seed, inputs, checkpoints] of cases) {
  const config = makeConfig({ ...overrides, seed });
  const world = createWorld(config);
  const pending = [...inputs];
  const out = [];
  let exactUntil = null;
  for (let t = 1; t <= Math.max(...checkpoints); t++) {
    while (pending.length && pending[0].tick <= world.tick) replayInput(world, pending.shift());
    const fogged = world.objects.map((o) => o.fog > 0);
    tickWorld(world);
    if (exactUntil === null && world.objects.some((o, k) => fogged[k] && o.fog === 0)) exactUntil = world.tick;
    if (checkpoints.includes(world.tick)) {
      out.push(`${world.tick}:${stateHash(world)}:${computeRifts(world.field, world.agents.committed, world.laws, config.rifts.weights).length}:${discreteHash(world)}`);
    }
  }
  console.log([name, [...toParams(config)].join(','), seed, inputs.map(text).join(' '), out.join(' '), exactUntil ?? 999999].join(' | '));
}
