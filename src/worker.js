import { makeConfig, LAWS } from './sim/config.js';
import { createWorld, tickWorld, kick, cut, heal } from './sim/world.js';
import { lawStats, stateHash, sample } from './sim/metrics.js';
import { computeRifts } from './sim/rifts.js';
import { inspectAgent } from './sim/inspect.js';

let world, paused = false, speed = 1, last = null, owed = 0, checkpoint = null, selected = null, samples = [], consensus = LAWS.map(() => null);

function takeSample() {
  const rifts = computeRifts(world.field, world.agents.committed, world.laws, world.config.rifts.weights);
  samples.push(sample(world, rifts.length, samples.at(-1)));
  if (samples.length > 600) samples.shift(); // 5 minutes at speed 1
}

function advance() {
  tickWorld(world);
  // First tick at which every agent has committed the same value.
  world.agents.committed.forEach((values, l) => {
    if (consensus[l] === null && world.tick % 6 === 1 && values.every((v) => v === values[0])) consensus[l] = world.tick;
  });
  if (world.tick % 30 === 0) takeSample();
  // Taken at exact multiples of 600 so hashes are comparable between runs.
  if (world.tick % 600 === 0) checkpoint = { hash: stateHash(world), tick: world.tick };
}

function init({ seed, rule, name, splitBrain, liars = 0 }) {
  world = createWorld(makeConfig({ seed, protocol: { rule, name, splitBrain }, agents: { liarRatio: liars } }));
  checkpoint = null;
  selected = null;
  samples = [];
  consensus = LAWS.map(() => null);
  const { agents, graph, field } = world;
  const edges = graph.flatMap((links, i) => links.filter((l) => l.to > i).map((l) => [i, l.to]));
  postMessage({ type: 'init', x: agents.x, y: agents.y, zealot: agents.zealot, honest: agents.honest, edges, field, config: world.config });
  snapshot();
}

function snapshot() {
  const { agents, objects, tick } = world;
  postMessage({
    type: 'frame', tick,
    belief: agents.belief.map((a) => a.slice()),
    committed: agents.committed.map((a) => a.slice()),
    objects: objects.map(({ x, y, r, fog }) => ({ x, y, r, sigma: Math.sqrt(fog) })),
    stats: agents.committed.map(lawStats),
    checkpoint,
    samples, consensus,
    leaders: world.protocol.leaders(),
    cutX: world.cutX,
    down: world.graph.flatMap((links, i) => links.filter((l) => !l.up && l.to > i).map((l) => [i, l.to])),
    rifts: computeRifts(world.field, agents.committed, world.laws, world.config.rifts.weights),
    inspected: selected === null ? null : inspectAgent(world, selected),
  });
}

// Wall-clock time only decides how many ticks to run; it never enters the simulation.
function loop(now) {
  if (world && !paused && last !== null) {
    owed += Math.min(now - last, 100) * 0.06 * speed;
    const ticks = Math.floor(owed);
    owed -= ticks;
    for (let i = 0; i < ticks; i++) advance();
    if (ticks) snapshot();
  }
  last = now;
}
setInterval(() => loop(performance.now()), 1000 / 60);

onmessage = ({ data }) => {
  if (data.type === 'init') init(data);
  else if (data.type === 'pause') { paused = data.paused; snapshot(); }
  else if (data.type === 'speed') speed = data.speed;
  else if (data.type === 'step') { advance(); snapshot(); }
  else if (data.type === 'select') { selected = data.agent; snapshot(); }
  else if (data.type === 'vote') {
    // Run up to and including the next protocol step.
    const step = world.step;
    while (world.step === step) advance();
    snapshot();
  }
  else if (data.type === 'cut') { cut(world); snapshot(); }
  else if (data.type === 'heal') { heal(world); snapshot(); }
  else if (data.type === 'kick') { kick(world); snapshot(); }
};
