// Scenarios (the "Puzzles"). Each one fixes a universe, a goal and a time limit, and the Prophet's only tool is the whisper.
// Pure simulation code: the headless runner and the tests use it as the browser does.
import { makeConfig, LAWS, LAW, describeLaw } from './config.js';
import { createWorld } from './world.js';
import { computeRifts } from './rifts.js';
import { protocols } from './protocols/index.js';

export const GOAL_SHARE = 0.95; // of eligible agents must have committed the target level ...
export const HOLD_TICKS = 180; // ... and keep it for three seconds
const SECOND = 60;

const BASE = { gravity_strength: 12, friction: 3, gravity_angle: 0, speed_limit: 31, persistence: 1 };

// Every agent believes and has committed the same level of every law, unless told otherwise.
function settle(world, levels = {}) {
  LAWS.forEach((id, l) => {
    const v = id in levels ? levels[id] : BASE[id];
    world.agents.belief[l].fill(v);
    world.agents.committed[l].fill(v);
  });
}

function shuffled(world) {
  const order = [...world.graph.keys()];
  for (let i = order.length - 1; i > 0; i--) {
    const j = world.rng.int(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// Gives agents beliefs on one law in the stated numbers, in a seeded random order. plan = [[level, count], ...]
function assign(world, law, plan, only = [...world.graph.keys()]) {
  const order = shuffled(world).filter((i) => only.includes(i));
  let at = 0;
  for (const [level, count] of plan) for (let k = 0; k < count; k++) world.agents.belief[LAW[law]][order[at++]] = level;
}

export const scenarios = [
  {
    id: 'lone-prophet',
    title: 'The Lone Prophet',
    cosmology: 'Senate (Paxos)',
    brief: 'Gravity pulls down. In the Senate any dissatisfied agent can put its belief to a vote, and the others just vote it through.',
    goal: 'Make gravity pull up',
    hint: 'Click an agent, then press Whisper. A bigger dot is easier to persuade.',
    target: { law: 'gravity_angle', level: 8 },
    seconds: 120,
    config: { seed: 'scenario-lone-prophet', events: [], protocol: { name: 'paxos', mutation: 0, proposeRate: 3 } },
    setup: (world) => settle(world),
  },
  {
    id: 'swing-vote',
    title: 'Swing Vote',
    cosmology: 'Monarchy (Raft)',
    brief: 'Objects are dissolving: persistence has collapsed. The king writes the law of the land from the plurality of what his subjects believe, and counts his own belief twice. The count is close.',
    goal: 'Restore persistence',
    hint: 'Yellow dots believe in persistence, dark dots do not. Turn enough dark dots yellow to tip the count.',
    target: { law: 'persistence', level: 1 },
    seconds: 150,
    config: { seed: 'scenario-swing-vote', events: [], protocol: { name: 'raft', mutation: 0 } },
    setup(world) {
      settle(world, { persistence: 0 });
      assign(world, 'persistence', [[1, 97], [0, 103]]);
    },
  },
  {
    id: 'frozen-realm',
    title: 'Frozen Realm',
    cosmology: 'Senate (Paxos), network cut',
    brief: 'The network is cut and the western third is a minority: it cannot reach a quorum, so its physics is frozen. The network heals on its own after one minute.',
    goal: 'Slow the whole world down (speed limit to its lowest)',
    hint: 'Only the larger side can pass laws. Once it has, Heal reunites the two sides sooner.',
    target: { law: 'speed_limit', level: 0 },
    seconds: 120,
    allow: ['heal'],
    config: {
      seed: 'scenario-frozen-realm',
      events: [{ tick: 0, type: 'partition', cut: { x: 700 } }, { tick: 60 * SECOND, type: 'heal' }],
      protocol: { name: 'paxos', mutation: 0, proposeRate: 3 },
    },
    setup: (world) => settle(world),
  },
  {
    id: 'plurality-rule',
    title: 'Plurality Rule',
    cosmology: 'Monarchy (Raft)',
    brief: 'The king does not need a majority, only the largest group. Beliefs about the direction of gravity are scattered, and "down" leads by a little.',
    goal: 'Make gravity pull up',
    hint: 'Whispering a believer in "down" costs the leader a vote and gives you one.',
    target: { law: 'gravity_angle', level: 8 },
    seconds: 180,
    config: { seed: 'scenario-plurality-rule', events: [], protocol: { name: 'raft', mutation: 0 } },
    setup(world) {
      settle(world);
      const others = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
      const spread = Array.from({ length: 146 }, (_, k) => others[k % others.length]);
      const plan = [[0, 30], [8, 24], ...others.map((level) => [level, spread.filter((v) => v === level).length])];
      assign(world, 'gravity_angle', plan);
    },
  },
  {
    id: 'byzantine-invasion',
    title: 'Byzantine Invasion',
    cosmology: 'Paranoia (PBFT)',
    brief: 'A quarter of the agents are liars, drawn as red triangles. They tell different neighbours different things and vote for a poison value. The honest agents are split on gravity, and PBFT needs more than two thirds to agree.',
    goal: 'Switch gravity off, among the honest agents',
    hint: 'Liars do not count toward the goal. Persuade honest dots.',
    target: { law: 'gravity_strength', level: 0 },
    seconds: 240,
    eligible: (world, i) => !!world.agents.honest[i],
    config: { seed: 'scenario-byzantine-invasion', events: [], protocol: { name: 'pbft', mutation: 0 }, agents: { liarRatio: 0.25 } },
    setup(world) {
      settle(world);
      const honest = [...world.graph.keys()].filter((i) => world.agents.honest[i]);
      const liars = [...world.graph.keys()].filter((i) => !world.agents.honest[i]);
      assign(world, 'gravity_strength', [[0, 68], [12, honest.length - 68]], honest);
      assign(world, 'gravity_strength', [[7, liars.length]], liars);
    },
  },
];

export function startScenario(id, seed) {
  const scenario = scenarios.find((s) => s.id === id);
  if (!scenario) throw new Error(`no scenario ${id}`);
  const config = makeConfig(seed ? { ...scenario.config, seed } : scenario.config);
  const world = createWorld(config);
  scenario.setup(world);
  world.protocol = protocols[config.protocol.name](); // restart the protocol from the prepared state
  world.protocol.init(world);
  return { world, session: createSession(scenario) };
}

export function createSession(scenario) {
  return {
    scenario, status: 'playing', // playing, won or lost
    heldSince: null, // tick at which the goal was first met in the current unbroken run
    share: 0, whispers: 0, collateral: 0, // collateral: most rift cells seen on laws other than the target
    result: null,
  };
}

const eligibleAgents = (world, scenario) => [...world.graph.keys()].filter((i) => !scenario.eligible || scenario.eligible(world, i));

// Call once after every tick. Time is counted in ticks, never from a clock.
export function updateSession(session, world) {
  if (session.status !== 'playing') return session;
  const { scenario } = session;
  const { law, level } = scenario.target;
  const l = LAW[law], tick = world.tick;
  const who = eligibleAgents(world, scenario);
  session.share = who.filter((i) => world.agents.committed[l][i] === level).length / who.length;
  session.whispers = world.inputs.filter((e) => e.type === 'whisper').length;
  if (tick % 30 === 0) {
    const weights = world.config.rifts.weights.map((w, k) => (k === l ? 0 : w));
    const { edges } = computeRifts(world.field, world.agents.committed, world.laws, weights);
    session.collateral = Math.max(session.collateral, edges.length);
  }
  if (session.share >= GOAL_SHARE) session.heldSince ??= tick;
  else session.heldSince = null;
  if (session.heldSince !== null && tick - session.heldSince >= HOLD_TICKS) finish(session, 'won', session.heldSince);
  else if (tick >= scenario.seconds * SECOND) finish(session, 'lost', tick);
  return session;
}

// Score: 1000 less 2 per second, 75 per whisper and 1 per collateral rift cell. A loss scores nothing.
export function score({ seconds, whispers, collateral }) {
  return Math.max(0, Math.round(1000 - 2 * seconds - 75 * whispers - collateral));
}

function finish(session, status, tick) {
  session.status = status;
  const seconds = tick / SECOND;
  session.result = { seconds, whispers: session.whispers, collateral: session.collateral };
  session.result.score = status === 'won' ? score(session.result) : 0;
}

export function describeTarget(world, scenario) {
  const { law, level } = scenario.target;
  return `${law} = ${describeLaw(world.config.laws[law], level)}`;
}
