// The world: createWorld(config) builds a universe, tickWorld(world) advances it by one tick (1/60 s).
//
// A world is one plain object holding everything: the agents (position, beliefs, committed laws...), the network
// graph, the field (which agent rules which map cell), the balls, the protocol ("cosmology") that decides how agents
// agree, and the log of player inputs. Nothing in here touches the screen or a clock, which is what makes a universe
// reproducible from seed + config + input log.
//
// One tick = apply scheduled cut/heal events, run a protocol step every `stepInterval` ticks (a "vote"), then step the
// physics. The player's few powers (kick, cut, heal, whisper) are functions at the bottom; each logs itself so that
// replayInput can reproduce it.
import { LAWS } from './config.js';
import { createRng } from './rng.js';
import { buildGraph, cutLinks, healLinks, findGroups } from './graph.js';
import { buildField, observedCells } from './field.js';
import { createObjects, stepPhysics } from './physics.js';
import { protocols } from './protocols/index.js';
import { createMailbox } from './network.js';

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
  const graph = buildGraph(x, y, config.network, rng);
  const world = {
    config, rng, agents, laws, graph,
    physicsRng: createRng(`${config.seed}:physics`), // collapse and kicks, apart from the votes so objects can never sway the laws
    chosen: new Map(), violations: 0, // safety bookkeeping for quorum protocols
    groups: findGroups(graph),
    cutX: null, // where the last cut was made, or null when healed
    flips: 0, // committed-value changes since the start
    field: buildField(config.world, x, y),
    objects: createObjects(config.objects.count, config.world, rng),
    history: Array.from({ length: depth }, () => laws.map(() => new Uint8Array(n))),
    tick: 0, step: 0,
    inputs: [], // log of player inputs: { tick, type }
    whisperReadyAt: 0, // tick of the next allowed whisper
  };
  agents.honest = pickHonest(config.agents.liarRatio, n, rng);
  world.field.observed = observedCells(world.field, x, y, agents.observer, config.agents.sightRadius);
  world.mail = createMailbox(world);
  world.protocol = protocols[config.protocol.name]();
  world.protocol.init(world);
  return world;
}

// Exactly round(ratio * n) liars, chosen by a seeded shuffle. Draws nothing from the rng when there are none,
// so universes without liars are identical to what they were before liars existed.
function pickHonest(ratio, n, rng) {
  const honest = new Uint8Array(n).fill(1);
  const liars = Math.round(ratio * n);
  if (liars === 0) return honest;
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let k = 0; k < liars; k++) honest[order[k]] = 0;
  return honest;
}

function applyEvent(world, event) {
  if (event.type === 'partition') {
    cutLinks(world.graph, world.agents.x, event.cut.x);
    world.cutX = event.cut.x;
  } else if (event.type === 'heal') {
    healLinks(world.graph);
    world.cutX = null;
  }
  world.groups = findGroups(world.graph);
  world.mail.reroute();
  world.protocol.onLinksChanged(world);
}

export function tickWorld(world) {
  for (const event of world.config.events) if (event.tick === world.tick) applyEvent(world, event);
  if (world.tick % world.config.protocol.stepInterval === 0) {
    world.protocol.step(world);
    if (world.protocol.name !== 'gossip') world.step++;
  }
  stepPhysics(world);
  world.tick++;
}

// Player input. Logged so that seed + config + input log reproduces the universe.
export function kick(world) {
  world.inputs.push({ tick: world.tick, type: 'kick' });
  for (const o of world.objects) {
    o.vx += world.physicsRng.range(-500, 500);
    o.vy -= world.physicsRng.range(200, 700);
  }
}

export function cut(world, x = world.config.world.width / 2) {
  const event = { tick: world.tick, type: 'partition', cut: { x } };
  world.inputs.push(event);
  applyEvent(world, event);
}

export function heal(world) {
  const event = { tick: world.tick, type: 'heal' };
  world.inputs.push(event);
  applyEvent(world, event);
}

// The Prophet's whisper: the player's only power. One agent, one law, one level. The agent takes it up with probability equal to its
// persuadability (never a zealot); how far it spreads is up to the protocol and the network.
// Only one whisper can be active at a time: the next one is allowed WHISPER_COOLDOWN ticks later.
export const WHISPER_COOLDOWN = 120;

export function whisper(world, agent, law, level) {
  const valid = Number.isInteger(agent) && agent >= 0 && agent < world.graph.length
    && Number.isInteger(law) && law >= 0 && law < world.laws.length
    && Number.isInteger(level) && level >= 0 && level < world.laws[law].levels;
  if (!valid) return { ok: false, reason: 'invalid' };
  if (world.tick < world.whisperReadyAt) return { ok: false, reason: 'cooldown', wait: world.whisperReadyAt - world.tick };
  world.inputs.push({ tick: world.tick, type: 'whisper', agent, law, level });
  world.whisperReadyAt = world.tick + WHISPER_COOLDOWN;
  const { agents } = world;
  const adopted = world.rng.float() < agents.persuadability[agent] && !agents.zealot[agent];
  if (adopted) {
    agents.belief[law][agent] = level;
    agents.stable[law][agent] = 0;
  }
  return { ok: true, adopted };
}

// Replays one logged input, so that seed + config + input log reproduces a universe.
export function replayInput(world, input) {
  if (input.type === 'kick') kick(world);
  else if (input.type === 'whisper') whisper(world, input.agent, input.law, input.level);
  else if (input.type === 'partition') cut(world, input.cut.x);
  else if (input.type === 'heal') heal(world);
}
