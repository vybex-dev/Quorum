import { LAWS } from './config.js';
import { createRng } from './rng.js';
import { buildGraph } from './graph.js';
import { buildField } from './field.js';
import { createObjects, stepPhysics } from './physics.js';
import { gossipStep } from './protocols/gossip.js';

export function createWorld(config) {
  const rng = createRng(config.seed);
  const n = config.agents.count;
  const { width, height } = config.world;
  const x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = rng.range(0, width); y[i] = rng.range(0, height); }

  const laws = LAWS.map((id) => config.laws[id]);
  const belief = laws.map((l) => Uint8Array.from({ length: n }, () => rng.int(l.levels)));
  const agents = {
    x, y, belief,
    committed: belief.map((b) => b.slice()),
    stable: laws.map(() => new Uint8Array(n)),
    persuadability: Float64Array.from({ length: n }, () => rng.float()),
    zealot: Uint8Array.from({ length: n }, () => (rng.float() < config.agents.zealotRatio ? 1 : 0)),
    observer: Uint8Array.from({ length: n }, () => (rng.float() < config.agents.observerRatio ? 1 : 0)),
  };
  const depth = config.network.latency[1] + 1;
  return {
    config, rng, agents, laws,
    graph: buildGraph(x, y, config.network, rng),
    field: buildField(config.world, x, y),
    objects: createObjects(config.objects.count, config.world, rng),
    history: Array.from({ length: depth }, () => laws.map(() => new Uint8Array(n))),
    tick: 0, step: 0,
    inputs: [], // log of player inputs: { tick, type }
  };
}

export function tickWorld(world) {
  if (world.tick % world.config.protocol.stepInterval === 0) gossipStep(world);
  stepPhysics(world);
  world.tick++;
}

// Player input. Logged so that seed + config + input log reproduces the universe.
export function kick(world) {
  world.inputs.push({ tick: world.tick, type: 'kick' });
  for (const o of world.objects) {
    o.vx += world.rng.range(-500, 500);
    o.vy -= world.rng.range(200, 700);
  }
}
