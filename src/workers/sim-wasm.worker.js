// The simulation worker for the Rust core. It speaks the same messages as sim-js.worker.js (listed at the top of that file), so the page does not care which one runs.
// Gossip only, no scenarios. Large worlds (up to 20,000 agents) and moving agents live here.
import { makeConfig, LAWS } from '../sim/config.js';
import { loadCore, WasmWorld } from '../sim/wasm.js';
import { lawStats, sample } from '../sim/metrics.js';
import { computeRiftsFlat } from '../sim/rifts.js';
import { samplesToCsv } from '../sim/csv.js';

export const MAX_AGENTS = 20000;
let core = null, world = null, paused = false, speed = 1, last = null, owed = 0, selected = null, samples = [], consensus = [];
let samplesDirty = true, pending = [], checkpoint = null, lastWhisper = null, riftsAt = -1, rifts = null, stats = null, cutKey = null, down = [];

const loaded = loadCore().then((c) => { core = c; });

function laws() { return LAWS.map((_, l) => world.committed(l)); }

function takeSample() {
  const committed = laws(), belief = LAWS.map((_, l) => world.belief(l));
  const view = {
    tick: world.tick, step: world.step, flips: world.flips, config: world.config, field: world.field,
    agents: { x: world.x, committed, belief }, groups: { sizes: world.groupSizes() }, protocol: { canCommit: () => true },
  };
  samples.push(sample(view, world.riftLength(), samples.at(-1)));
  if (samples.length > 600) samples.shift();
  samplesDirty = true;
}

function advance() {
  while (pending.length && pending[0].tick <= world.tick) world.replayInput(pending.shift());
  world.advance(1);
  if (world.tick % 6 === 1) {
    LAWS.forEach((_, l) => { if (consensus[l] === null && world.committed(l).every((v, _i, a) => v === a[0])) consensus[l] = world.tick; });
  }
  if (world.tick % 30 === 0) takeSample();
  if (world.tick % 600 === 0) checkpoint = { hash: world.hash(), tick: world.tick };
}

async function init({ overrides = {}, inputs = [] }) {
  await loaded;
  const big = (overrides.agents?.count ?? 200) > 2000;
  const o = { ...overrides, protocol: { ...overrides.protocol, name: 'gossip' } };
  if (big && !o.world?.cell) o.world = { ...o.world, cell: 10 }; // 25-unit cells are coarser than the agents
  const config = makeConfig(o);
  config.agents.count = Math.min(MAX_AGENTS, Math.max(10, Math.round(config.agents.count)));
  world = new WasmWorld(core, config);
  pending = [...inputs].sort((a, b) => a.tick - b.tick);
  samples = []; consensus = LAWS.map(() => null); checkpoint = null; lastWhisper = null; selected = null;
  riftsAt = -1; rifts = null; stats = null; cutKey = null; samplesDirty = true;
  const field = world.field, edges = world.edges();
  postMessage({
    type: 'init', engine: 'wasm', x: world.x.slice(), y: world.y.slice(), zealot: world.zealot.slice(), honest: new Uint8Array(world.n).fill(1),
    persuadability: world.persuadability.slice(), flatEdges: true, edges: Uint32Array.from(edges.flat()), config,
    field: { cols: field.cols, rows: field.rows, cell: field.cell, owner: field.owner.slice(), observed: field.observed.slice() }, scenario: null,
  });
  snapshot();
}

function inspect(i) {
  const { off, to, up, delay } = world.graph, beliefs = LAWS.map((_, l) => world.belief(l));
  const heard = [];
  for (let e = off[i]; e < off[i + 1]; e++) heard.push({ from: to[e], delay: delay[e], up: !!up[e], values: beliefs.map((b) => b[to[e]]) });
  return {
    id: i, belief: beliefs.map((b) => b[i]), committed: LAWS.map((_, l) => world.committed(l)[i]), stable: LAWS.map((_, l) => world.stable(l)[i]),
    commitAfter: world.config.protocol.commitAfter, persuadability: world.persuadability[i], zealot: !!world.zealot[i], liar: false, observer: !!world.observer[i],
    status: world.moving ? 'Moving.' : '', messages: [], groupSize: world.groupSizes()[world.group[i]], heard,
  };
}

function snapshot() {
  const copies = [];
  const belief = LAWS.map((_, l) => { const a = world.belief(l).slice(); copies.push(a.buffer); return a; });
  const committed = LAWS.map((_, l) => { const a = world.committed(l).slice(); copies.push(a.buffer); return a; });
  // The votes change every sixth tick (and the field whenever agents move), so the costly derived views are rebuilt only then.
  const fresh = world.step !== riftsAt;
  if (fresh) {
    riftsAt = world.step;
    rifts = computeRiftsFlat(world.field, committed, world.laws, world.config.rifts.weights);
    stats = committed.map((values) => lawStats(values));
  }
  const key = world.cutX;
  if (key !== cutKey) { cutKey = key; down = Uint32Array.from(world.edges(true).flat()); }
  const frame = {
    type: 'frame', tick: world.tick, belief, committed, stats, checkpoint, consensus, samples: samplesDirty ? samples : null, leaders: [], cutX: world.cutX, down,
    objects: world.objects.map(({ x, y, r, fog }) => ({ x, y, r, sigma: Math.sqrt(fog) })),
    rifts: fresh ? rifts : null, inspected: selected === null ? null : inspect(selected),
    whisper: { readyAt: world.whisperReadyAt, last: lastWhisper }, session: null,
  };
  samplesDirty = false;
  if (world.moving && fresh) { // agents only move at protocol steps, so positions travel with the votes
    frame.x = world.x.slice(); frame.y = world.y.slice();
    const f = world.field;
    frame.owner = f.owner.slice(); frame.observed = f.observed.slice();
    copies.push(frame.x.buffer, frame.y.buffer, frame.owner.buffer, frame.observed.buffer);
  }
  postMessage(frame, copies);
}

// Wall-clock time only decides how many ticks to run; it never enters the simulation.
function loop(now) {
  if (world && !paused && last !== null) {
    owed += Math.min(now - last, 100) * 0.06 * speed;
    let ticks = Math.floor(owed);
    owed -= ticks;
    const start = performance.now();
    let ran = 0;
    for (; ran < ticks; ran++) {
      advance();
      if (performance.now() - start > 30) { owed = 0; ran++; break; } // too slow for this speed: run fewer ticks, stay responsive
    }
    if (ran) snapshot();
  }
  last = now;
}
setInterval(() => loop(performance.now()), 1000 / 60);

onmessage = async ({ data }) => {
  if (data.type === 'init') return init(data);
  await loaded;
  if (data.type === 'pause') { paused = data.paused; if (world) snapshot(); }
  else if (data.type === 'speed') speed = data.speed;
  else if (!world) return;
  else if (data.type === 'step') { advance(); snapshot(); }
  else if (data.type === 'select') { selected = data.agent; snapshot(); }
  else if (data.type === 'vote') { const step = world.step; while (world.step === step) advance(); snapshot(); }
  else if (data.type === 'inputs') postMessage({ type: 'inputs', inputs: world.inputs });
  else if (data.type === 'csv') postMessage({ type: 'csv', text: samplesToCsv(samples, LAWS) });
  else if (data.type === 'whisper') {
    const result = world.whisper(data.agent, data.law, data.level);
    lastWhisper = { ...result, tick: world.tick, agent: data.agent, law: data.law, level: data.level, persuadability: world.persuadability[data.agent] };
    snapshot();
  }
  else if (data.type === 'cut') { world.cut(); snapshot(); }
  else if (data.type === 'heal') { world.heal(); snapshot(); }
  else if (data.type === 'kick') { world.kick(); snapshot(); }
};
