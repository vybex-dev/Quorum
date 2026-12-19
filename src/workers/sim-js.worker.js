// The simulation worker (JavaScript engine). It owns the world, runs it at the chosen speed and sends the page a snapshot
// after every batch of ticks. The page never touches the world directly: it only sends the messages below.
// src/workers/sim-wasm.worker.js speaks exactly the same messages for the Rust core, so the page does not care which runs.
//
// Page -> worker                                         Worker -> page
//   init { overrides, inputs }  new free-play universe     init   static facts: positions, links, field, config, scenario
//   scenario { id, inputs }     start a puzzle             frame  everything that changes: beliefs, laws in force, balls,
//   pause { paused } / speed { speed }                            rifts, chart samples, inspected agent, puzzle progress
//   step / vote                 advance one tick / one vote  inputs the log of player actions (for share links)
//   select { agent }            inspect an agent           csv    the metrics file
//   whisper { agent, law, level } / cut / heal / kick      the player's powers (all logged, so a universe can be replayed)
//   inputs / csv                ask for the log / the file
//
// Wall-clock time only decides how many ticks to run per animation frame; it never enters the simulation itself.
import { makeConfig, LAWS } from '../sim/config.js';
import { createWorld, tickWorld, kick, cut, heal, whisper, replayInput } from '../sim/world.js';
import { samplesToCsv } from '../sim/csv.js';
import { startScenario, updateSession, GOAL_SHARE, HOLD_TICKS } from '../sim/scenarios.js';
import { lawStats, stateHash, sample } from '../sim/metrics.js';
import { computeRifts } from '../sim/rifts.js';
import { inspectAgent } from '../sim/inspect.js';

let session = null, lastWhisper = null, pending = []; // pending: logged inputs still to be replayed
let world, paused = false, speed = 1, last = null, owed = 0, checkpoint = null, selected = null, samples = [], consensus = LAWS.map(() => null);

function takeSample() {
  const rifts = computeRifts(world.field, world.agents.committed, world.laws, world.config.rifts.weights);
  samples.push(sample(world, rifts.length, samples.at(-1)));
  if (samples.length > 600) samples.shift(); // 5 minutes at speed 1
}

function advance() {
  while (pending.length && pending[0].tick <= world.tick) replayInput(world, pending.shift());
  tickWorld(world);
  if (session) updateSession(session, world);
  // First tick at which every agent has committed the same value.
  world.agents.committed.forEach((values, l) => {
    if (consensus[l] === null && world.tick % 6 === 1 && values.every((v) => v === values[0])) consensus[l] = world.tick;
  });
  if (world.tick % 30 === 0) takeSample();
  // Taken at exact multiples of 600 so hashes are comparable between runs.
  if (world.tick % 600 === 0) checkpoint = { hash: stateHash(world), tick: world.tick };
}

function init({ overrides = {}, inputs = [] }) {
  session = null;
  begin(createWorld(makeConfig(overrides)), inputs);
}

function begin(created, inputs = []) {
  world = created;
  pending = [...inputs].sort((a, b) => a.tick - b.tick);
  lastWhisper = null;
  checkpoint = null;
  selected = null;
  samples = [];
  consensus = LAWS.map(() => null);
  const { agents, graph, field } = world;
  const edges = graph.flatMap((links, i) => links.filter((l) => l.to > i).map((l) => [i, l.to]));
  const scenario = session && (({ id, title, cosmology, brief, goal, hint, target, seconds, allow = [] }) => ({ id, title, cosmology, brief, goal, hint, target, seconds, allow, goalShare: GOAL_SHARE }))(session.scenario);
  postMessage({ type: 'init', x: agents.x, y: agents.y, zealot: agents.zealot, honest: agents.honest, persuadability: agents.persuadability, edges, field, config: world.config, scenario });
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
    whisper: { readyAt: world.whisperReadyAt, last: lastWhisper },
    session: session && {
      status: session.status, share: session.share, whispers: session.whispers, collateral: session.collateral, result: session.result,
      left: Math.max(0, session.scenario.seconds * 60 - world.tick), held: session.heldSince === null ? 0 : Math.min(1, (world.tick - session.heldSince) / HOLD_TICKS),
    },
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
  else if (data.type === 'pause') { paused = data.paused; if (world) snapshot(); }
  else if (data.type === 'speed') speed = data.speed;
  else if (data.type === 'step') { advance(); snapshot(); }
  else if (data.type === 'select') { selected = data.agent; snapshot(); }
  else if (data.type === 'vote') {
    // Run up to and including the next protocol step.
    const step = world.step;
    while (world.step === step) advance();
    snapshot();
  }
  else if (data.type === 'scenario') { const started = startScenario(data.id); session = started.session; begin(started.world, data.inputs); }
  else if (data.type === 'inputs') postMessage({ type: 'inputs', inputs: world.inputs });
  else if (data.type === 'csv') postMessage({ type: 'csv', text: samplesToCsv(samples, LAWS) });
  else if (data.type === 'whisper') {
    const result = whisper(world, data.agent, data.law, data.level);
    lastWhisper = { ...result, tick: world.tick, agent: data.agent, law: data.law, level: data.level, persuadability: world.agents.persuadability[data.agent] };
    snapshot();
  }
  else if (data.type === 'cut' && !session) { cut(world); snapshot(); }
  else if (data.type === 'heal' && (!session || session.scenario.allow?.includes('heal'))) { heal(world); snapshot(); }
  else if (data.type === 'kick') { kick(world); snapshot(); }
};
