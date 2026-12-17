// Research mode (section 11). Each experiment is a grid of conditions run over several seeds, one CSV row per run.
// Pure simulation code with no clock and no rendering: the Node runner and the browser worker both call it, and the
// same experiment id, seed count and seed prefix always give the same rows.
import { makeConfig, LAWS, LAW } from './config.js';
import { createRng } from './rng.js';
import { createWorld, tickWorld, whisper } from './world.js';
import { lawStats, countDomains } from './metrics.js';
import { protocols } from './protocols/index.js';
import { toCsv } from './csv.js';

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const quiet = (extra) => makeConfig({ events: [], objects: { count: 0 }, ...extra }); // no balls: they cannot affect a vote

// Restart the protocol from a state the experiment prepared by hand.
function restart(world) {
  world.protocol = protocols[world.config.protocol.name]();
  world.protocol.init(world);
}
function settle(world, levels) {
  LAWS.forEach((id, l) => { world.agents.belief[l].fill(levels[id]); world.agents.committed[l].fill(levels[id]); });
}
const NEUTRAL = { gravity_strength: 12, friction: 3, gravity_angle: 0, speed_limit: 31, persistence: 0 };
const run = (world, ticks) => { for (let i = 0; i < ticks; i++) tickWorld(world); };

const COSMOLOGY = {
  'gossip-plurality': { name: 'gossip', rule: 'plurality' },
  'gossip-median': { name: 'gossip', rule: 'median' },
  raft: { name: 'raft' },
  'raft+split-brain': { name: 'raft', splitBrain: true },
  paxos: { name: 'paxos' },
  'paxos+split-brain': { name: 'paxos', splitBrain: true },
  pbft: { name: 'pbft' },
};

// ---------------------------------------------------------------- E1
const TOPOLOGIES = ['knn', 'small-world', 'clustered', 'islands'];
const E1_HORIZON = 12000;
const CONSENSUS = 0.95; // share of agents on one committed value; mutation keeps a few agents off it in gossip
const E1_COSMOLOGIES = ['gossip-plurality', 'gossip-median', 'raft', 'paxos', 'pbft'];
const E1 = {
  id: 'E1',
  title: 'E1: time to consensus',
  question: 'How long until 95% of agents have committed the same value, by network topology and cosmology?',
  seeds: 3,
  cells: () => TOPOLOGIES.flatMap((topology) => E1_COSMOLOGIES.map((cosmology) => ({ topology, cosmology }))),
  run({ topology, cosmology }, seed) {
    const world = createWorld(quiet({ seed, network: { topology }, protocol: COSMOLOGY[cosmology] }));
    const reached = LAWS.map(() => null);
    while (world.tick < E1_HORIZON && reached.includes(null)) {
      tickWorld(world);
      if (world.tick % 6 !== 1) continue; // committed values change on protocol steps
      world.agents.committed.forEach((values, l) => {
        if (reached[l] === null && lawStats(values).share >= CONSENSUS) reached[l] = world.tick;
      });
    }
    return { ...Object.fromEntries(LAWS.map((id, l) => [`t_${id}`, reached[l]])), laws_reached: reached.filter((t) => t !== null).length };
  },
  summarize(rows) {
    const key = (t, p) => rows.filter((r) => r.topology === t && r.cosmology === p);
    const protocolsUsed = E1_COSMOLOGIES;
    const cell = (t, p) => key(t, p).map((r) => r.t_gravity_strength ?? E1_HORIZON);
    return {
      chart: {
        kind: 'bars', title: `Median ticks until 95% of agents agree on gravity strength (a run that never gets there counts as ${E1_HORIZON})`, yLabel: 'ticks',
        groups: TOPOLOGIES, series: protocolsUsed.map((p) => ({ name: p, values: TOPOLOGIES.map((t) => median(cell(t, p))) })),
      },
      table: {
        head: ['topology', ...protocolsUsed.map((p) => `${p}: reached`)],
        rows: TOPOLOGIES.map((t) => [t, ...protocolsUsed.map((p) => {
          const rs = key(t, p);
          return `${rs.filter((r) => r.t_gravity_strength !== null).length}/${rs.length}`;
        })]),
      },
    };
  },
};

// ---------------------------------------------------------------- E2
const MUTATIONS = [0, 0.02, 0.05, 0.1, 0.2, 0.4];
const ZEALOTS = [0, 0.1, 0.2, 0.3];
const E2 = {
  id: 'E2',
  title: 'E2: stability under noise and zealots',
  question: 'A gossip universe starts in full agreement. How much random mutation can it take before the agreement dissolves, and how much do zealots, who hold the established law, help to keep it?',
  seeds: 3,
  cells: () => ZEALOTS.flatMap((zealot) => MUTATIONS.map((mutation) => ({ mutation, zealot }))),
  run({ mutation, zealot }, seed) {
    const world = createWorld(quiet({ seed, protocol: { name: 'gossip', mutation }, agents: { zealotRatio: zealot } }));
    settle(world, NEUTRAL);
    run(world, 2000);
    const flips0 = world.flips, step0 = world.step;
    const order = [];
    for (let t = 0; t < 2000; t += 30) {
      run(world, 30);
      order.push(mean(world.agents.committed.map((values) => lawStats(values).share)));
    }
    const votes = world.step - step0;
    return {
      order: r4(mean(order)), // share of agents holding the most common committed value, averaged over laws and time
      flip_rate: r4((world.flips - flips0) / (votes * world.agents.x.length * LAWS.length)),
      distinct: r4(mean(world.agents.committed.map((values) => lawStats(values).distinct))),
    };
  },
  summarize(rows) {
    const at = (m, z) => mean(rows.filter((r) => r.mutation === m && r.zealot === z).map((r) => r.order));
    const phase = (v) => (v >= 0.9 ? 'ordered' : v >= 0.5 ? 'patchy' : 'disordered');
    return {
      chart: {
        kind: 'heatmap', title: 'Order: share of agents on the most common value (1 is a single universal law)',
        xLabel: 'mutation rate per vote', yLabel: 'zealot share', xs: MUTATIONS.map(String), ys: ZEALOTS.map(String),
        values: ZEALOTS.map((z) => MUTATIONS.map((m) => at(m, z))), words: ZEALOTS.map((z) => MUTATIONS.map((m) => phase(at(m, z)))),
      },
      table: {
        head: ['zealots \\ mutation', ...MUTATIONS.map(String)],
        rows: ZEALOTS.map((z) => [String(z), ...MUTATIONS.map((m) => `${at(m, z).toFixed(2)} ${phase(at(m, z))}`)]),
      },
    };
  },
};

// ---------------------------------------------------------------- E3
const LIARS = [0, 20, 40, 60, 64, 66, 67, 68, 70, 80, 100]; // of 200 agents; one third is 66.7
const E3 = {
  id: 'E3',
  title: 'E3: where the Byzantine cosmology breaks',
  question: 'How many liars can the Paranoia cosmology take before it stops committing? Theory says one third, which is between 66 and 67 of 200.',
  seeds: 3,
  cells: () => LIARS.map((liars) => ({ liars })),
  run({ liars }, seed) {
    const world = createWorld(quiet({ seed, protocol: { name: 'pbft' }, agents: { liarRatio: liars / 200 } }));
    const entries = () => Math.max(...world.protocol.applied());
    run(world, 4500);
    const half = entries();
    run(world, 4500);
    const honest = [...world.graph.keys()].filter((i) => world.agents.honest[i]);
    const late = entries() - half;
    return {
      liar_share: r4(liars / 200), entries: entries(), entries_late: late, max_view: Math.max(...world.protocol.views()),
      violations: world.violations,
      honest_distinct: new Set(honest.map((i) => world.agents.committed.map((c) => c[i]).join())).size,
      broken: late === 0 || world.violations > 0 ? 1 : 0, // nothing new committed in the second half, or two values for one entry
    };
  },
  summarize(rows) {
    const at = (l) => rows.filter((r) => r.liars === l);
    return {
      chart: {
        kind: 'line', title: 'Share of runs that stopped committing', xLabel: 'liars out of 200 agents', yLabel: 'share of runs broken', max: 1,
        xs: LIARS.map(String), series: [{ name: 'broken', values: LIARS.map((l) => mean(at(l).map((r) => r.broken))) }],
      },
      table: { head: ['liars', 'share', 'runs broken', 'mean entries'], rows: LIARS.map((l) => [String(l), (l / 200).toFixed(3), `${at(l).filter((r) => r.broken).length}/${at(l).length}`, mean(at(l).map((r) => r.entries)).toFixed(1)]) },
    };
  },
};

// ---------------------------------------------------------------- E4
const OUTCOMES = ['winner', 'compromise', 'stalemate', 'fragmented'];
const E4 = {
  id: 'E4',
  title: 'E4: how a merge conflict ends',
  question: 'The west believes friction should be 5 and the east believes 26. The network is cut down the middle, then healed. Does one side win, do they settle on something in between, or does the rift stay?',
  seeds: 5,
  cells: () => Object.keys(COSMOLOGY).map((cosmology) => ({ cosmology })),
  run({ cosmology }, seed) {
    const world = createWorld(quiet({
      seed, protocol: { mutation: 0, ...COSMOLOGY[cosmology] },
      events: [{ tick: 0, type: 'partition', cut: { x: 800 } }, { tick: 1800, type: 'heal' }],
    }));
    settle(world, NEUTRAL); // the law in force is neutral; the two halves merely believe different things
    world.agents.x.forEach((x, i) => { world.agents.belief[LAW.friction][i] = x < 800 ? 5 : 26; });
    restart(world);
    run(world, 6000);
    const values = world.agents.committed[LAW.friction], { top, share } = lawStats(values);
    const counts = [5, 26].map((v) => values.filter((c) => c === v).length);
    let outcome = 'fragmented', side = '';
    if (share >= 0.95) {
      outcome = top === 5 || top === 26 ? 'winner' : 'compromise';
      if (outcome === 'winner') side = top === 5 ? 'west' : 'east';
    } else if (counts[0] + counts[1] >= 0.9 * values.length) outcome = 'stalemate';
    return { outcome, winner_side: side, top_value: top, top_share: r4(share), west_holders: counts[0], east_holders: counts[1], domains: countDomains(world.field, values) };
  },
  summarize(rows) {
    const names = Object.keys(COSMOLOGY);
    const count = (name, o) => rows.filter((r) => r.cosmology === name && r.outcome === o).length;
    return {
      chart: {
        kind: 'bars', title: 'Runs by outcome after the heal', yLabel: 'runs', groups: names,
        series: OUTCOMES.map((o) => ({ name: o, values: names.map((n) => count(n, o)) })),
      },
      table: {
        head: ['cosmology', ...OUTCOMES, 'west won', 'east won'],
        rows: names.map((n) => [n, ...OUTCOMES.map((o) => String(count(n, o))), String(rows.filter((r) => r.cosmology === n && r.winner_side === 'west').length), String(rows.filter((r) => r.cosmology === n && r.winner_side === 'east').length)]),
      },
    };
  },
};

// ---------------------------------------------------------------- E5
const BUCKETS = ['periphery', 'middle', 'hub'];
const E5_MAX = 12; // whispers
const E5_GAP = 600; // ticks between whispers, enough for a vote to finish
function closeness(graph) { // 1 over the mean number of hops to every other agent
  const n = graph.length;
  return graph.map((_, start) => {
    const dist = new Int32Array(n).fill(-1);
    dist[start] = 0;
    const queue = [start];
    for (const i of queue) for (const { to } of graph[i]) if (dist[to] < 0) { dist[to] = dist[i] + 1; queue.push(to); }
    return (n - 1) / dist.reduce((a, b) => a + b, 0);
  });
}
const E5 = {
  id: 'E5',
  title: 'E5: whispers needed to flip a law',
  question: 'Persistence is off. Whisper agents that are well connected (hubs), average, or remote (periphery), one at a time, every 10 seconds, up to 12 times. How many whispers does it take for 95% of agents to commit it?',
  seeds: 5,
  cells: () => ['gossip', 'raft', 'paxos'].flatMap((protocol) => BUCKETS.map((bucket) => ({ protocol, bucket }))),
  run({ protocol, bucket }, seed) {
    const world = createWorld(quiet({ seed, protocol: { name: protocol, mutation: 0, proposeRate: 3 } }));
    settle(world, NEUTRAL);
    if (protocol === 'raft') { // a close vote, as in the Swing Vote scenario
      const rng = createRng(`${seed}:votes`), order = [...world.graph.keys()];
      for (let i = order.length - 1; i > 0; i--) { const j = rng.int(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      for (const i of order.slice(0, 97)) world.agents.belief[LAW.persistence][i] = 1;
    }
    restart(world);
    world.agents.persuadability.fill(1); // so that only the choice of agent differs
    const c = closeness(world.graph);
    const ranked = [...c.keys()].filter((i) => !world.agents.zealot[i]).sort((a, b) => c[b] - c[a] || a - b);
    const size = Math.round(ranked.length / 10);
    const mid = ranked.length >> 1;
    const chosen = { hub: ranked.slice(0, size), middle: ranked.slice(mid - (size >> 1), mid - (size >> 1) + size), periphery: ranked.slice(-size).reverse() }[bucket]
      .filter((i) => world.agents.belief[LAW.persistence][i] !== 1);
    const flipped = () => world.agents.committed[LAW.persistence].filter((v) => v === 1).length >= 0.95 * world.agents.x.length;
    let used = 0, at = null;
    while (at === null && used < E5_MAX) {
      whisper(world, chosen[used], LAW.persistence, 1);
      used++;
      for (let t = 0; t < E5_GAP && at === null; t++) { tickWorld(world); if (flipped()) at = world.tick; }
    }
    return { centrality: r4(mean(chosen.slice(0, used).map((i) => c[i]))), flipped: at === null ? 0 : 1, whispers: used, ticks_to_flip: at };
  },
  summarize(rows) {
    const rs = (p, b) => rows.filter((r) => r.protocol === p && r.bucket === b);
    const names = ['gossip', 'raft', 'paxos'];
    return {
      chart: {
        kind: 'bars', title: `Mean whispers used (a run that never flips counts as ${E5_MAX})`, yLabel: 'whispers', groups: names,
        series: BUCKETS.map((b) => ({ name: b, values: names.map((p) => mean(rs(p, b).map((r) => r.whispers))) })),
      },
      table: {
        head: ['cosmology', 'agents', 'flipped', 'mean whispers', 'mean ticks to flip', 'mean closeness'],
        rows: names.flatMap((p) => BUCKETS.map((b) => {
          const all = rs(p, b), won = all.filter((r) => r.flipped);
          return [p, b, `${won.length}/${all.length}`, mean(all.map((r) => r.whispers)).toFixed(1), won.length ? mean(won.map((r) => r.ticks_to_flip)).toFixed(0) : '-', mean(all.map((r) => r.centrality)).toFixed(3)];
        })),
      },
    };
  },
};

export const experiments = [E1, E2, E3, E4, E5];

// Runs every condition over `seeds` seeds named `${prefix}-1` ... Same seed names across conditions, so that
// two conditions meet the same agents and the same starting beliefs.
export function runExperiment(id, { seeds, prefix = 'q' } = {}, progress = () => {}) {
  const exp = experiments.find((e) => e.id === id);
  if (!exp) throw new Error(`no experiment ${id}`);
  const count = seeds ?? exp.seeds;
  const cells = exp.cells();
  const rows = [];
  for (const cell of cells) {
    for (let s = 1; s <= count; s++) {
      const seed = `${prefix}-${s}`;
      rows.push({ ...cell, seed, ...exp.run(cell, seed) });
      progress(rows.length, cells.length * count);
    }
  }
  return { id, rows, csv: toCsv(rows), summary: exp.summarize(rows) };
}
