import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { makeConfig, LAWS } from '../src/sim/config.js';
import { createWorld, tickWorld, whisper, kick, cut, heal, replayInput } from '../src/sim/world.js';
import { findGroups } from '../src/sim/graph.js';
import { stateHash, sample } from '../src/sim/metrics.js';
import { toCsv, samplesToCsv, fingerprint } from '../src/sim/csv.js';
import { encodeShare, decodeShare, diffConfig } from '../src/sim/share.js';
import { experiments, runExperiment } from '../src/sim/experiments.js';

const exp = (id) => experiments.find((e) => e.id === id);

test('csv: quotes only what needs it, and fingerprints are stable', () => {
  assert.equal(toCsv([{ a: 1, b: 'x,y', c: 'say "hi"', d: null }]), 'a,b,c,d\n1,"x,y","say ""hi""",\n');
  assert.equal(toCsv([]), '\n');
  assert.equal(fingerprint('quorum'), fingerprint('quorum'));
  assert.notEqual(fingerprint('quorum'), fingerprint('quorun'));
});

test('csv: the live metrics have one row per sample and five columns per law', () => {
  const w = createWorld(makeConfig());
  const samples = [];
  for (let i = 0; i < 90; i++) { tickWorld(w); if (w.tick % 30 === 0) samples.push(sample(w, 0, samples.at(-1))); }
  const lines = samplesToCsv(samples, LAWS).trim().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0].split(',').length, 8 + 5 * LAWS.length);
  assert.ok(lines[0].includes('persistence_domains'));
  assert.ok(lines.every((l) => l.split(',').length === lines[0].split(',').length));
});

test('topologies: every one is connected, and islands and clusters are mostly closed worlds', () => {
  const blockOf = (w) => { const { x, y } = w.agents, mx = (Math.min(...x) + Math.max(...x)) / 2, my = (Math.min(...y) + Math.max(...y)) / 2; return (i) => (x[i] < mx ? 0 : 1) + (y[i] < my ? 0 : 2); };
  const cross = {};
  for (const topology of ['knn', 'small-world', 'clustered', 'islands']) {
    const w = createWorld(makeConfig({ network: { topology } }));
    assert.equal(findGroups(w.graph).sizes.length, 1, `${topology} is connected`);
    const block = blockOf(w);
    cross[topology] = w.graph.reduce((n, links, i) => n + links.filter((l) => l.to > i && block(l.to) !== block(i)).length, 0);
  }
  assert.equal(cross.islands, 12, 'three bridges between each neighbouring pair of four islands');
  assert.ok(cross.clustered < cross['small-world'] / 3);
});

test('topologies: the default is still small-world, and each one is deterministic', () => {
  assert.equal(makeConfig().network.topology, 'small-world');
  for (const topology of ['knn', 'clustered', 'islands']) {
    const a = createWorld(makeConfig({ network: { topology } })), b = createWorld(makeConfig({ network: { topology } }));
    assert.equal(stateHash(a), stateHash(b));
    assert.notEqual(stateHash(a), stateHash(createWorld(makeConfig())));
  }
});

test('share: a universe survives the trip through a link, and the default universe needs no config', () => {
  assert.deepEqual(diffConfig(makeConfig()), {});
  const config = makeConfig({ seed: 'élan ✓', protocol: { name: 'raft', splitBrain: true }, agents: { liarRatio: 0.1 } });
  const diff = diffConfig(config);
  assert.deepEqual(diff, { seed: 'élan ✓', protocol: { name: 'raft', splitBrain: true }, agents: { liarRatio: 0.1 } });
  const text = encodeShare({ c: diff, i: [{ tick: 5, type: 'whisper', agent: 3, law: 1, level: 7 }] });
  assert.match(text, /^[A-Za-z0-9_-]+$/, 'safe in a URL');
  assert.deepEqual(decodeShare(text), { c: diff, s: undefined, i: [{ tick: 5, type: 'whisper', agent: 3, law: 1, level: 7 }] });
});

test('share: anything this program did not make is refused', () => {
  const ok = (p) => decodeShare(encodeShare(p));
  assert.ok(ok({ c: {} }));
  for (const bad of [null, '', '!!!', 'bm90IGpzb24', encodeShare([1]).slice(0, -3)]) assert.equal(decodeShare(bad), null, String(bad));
  assert.equal(ok({ c: { evil: 1 } }), null, 'unknown config key');
  assert.equal(ok({ c: { agents: { count: 1e9 } } }), null, 'a huge world');
  assert.equal(ok({ c: { objects: { count: 100000 } } }), null);
  assert.equal(ok({ c: { seed: 'x'.repeat(65) } }), null);
  assert.equal(ok({ c: { seed: 5 } }), null);
  assert.equal(ok({ i: [{ tick: -1, type: 'kick' }] }), null);
  assert.equal(ok({ i: [{ tick: 1, type: 'launch' }] }), null);
  assert.equal(ok({ i: [{ tick: 1, type: 'whisper', agent: 'a', law: 0, level: 0 }] }), null);
  assert.equal(ok({ i: Array.from({ length: 5001 }, () => ({ tick: 1, type: 'kick' })) }), null);
  assert.equal(decodeShare('A'.repeat(200001)), null);
});

test('share: config plus input log from a link rebuilds the same universe', () => {
  const config = makeConfig({ seed: 'replay-me', protocol: { name: 'paxos' }, events: [] });
  const a = createWorld(config);
  const script = { 60: () => whisper(a, 9, 0, 4), 90: () => kick(a), 300: () => cut(a, 600), 900: () => heal(a) };
  for (let i = 0; i < 1500; i++) { script[i]?.(); tickWorld(a); }
  const link = encodeShare({ c: diffConfig(a.config), i: a.inputs });
  const { c, i } = decodeShare(link);
  const b = createWorld(makeConfig(c));
  const pending = [...i];
  for (let t = 0; t < 1500; t++) {
    while (pending.length && pending[0].tick <= b.tick) replayInput(b, pending.shift());
    tickWorld(b);
  }
  assert.equal(stateHash(b), stateHash(a));
});

test('there are five experiments, E1 to E5, each with a question and a default seed count', () => {
  assert.deepEqual(experiments.map((e) => e.id), ['E1', 'E2', 'E3', 'E4', 'E5']);
  for (const e of experiments) assert.ok(e.question.length > 40 && e.seeds >= 1 && e.cells().length > 1);
  assert.throws(() => runExperiment('E9'), /no experiment/);
});

test('E1: the quorum cosmologies reach consensus and plurality gossip does not', () => {
  const at = (cosmology) => exp('E1').run({ topology: 'small-world', cosmology }, 'q-1');
  assert.notEqual(at('pbft').t_gravity_strength, null);
  assert.notEqual(at('raft').t_persistence, null);
  assert.equal(at('gossip-plurality').t_gravity_strength, null);
  assert.equal(at('pbft').laws_reached, 5);
});

test('E2: a settled world stays one value without noise and dissolves with a lot of it', () => {
  const quiet = exp('E2').run({ mutation: 0, zealot: 0 }, 'q-1');
  const noisy = exp('E2').run({ mutation: 0.4, zealot: 0 }, 'q-1');
  const anchored = exp('E2').run({ mutation: 0.4, zealot: 0.3 }, 'q-1');
  assert.equal(quiet.order, 1);
  assert.equal(quiet.flip_rate, 0);
  assert.ok(noisy.order < 0.3, `noisy ${noisy.order}`);
  assert.ok(anchored.order > noisy.order + 0.3, `zealots hold the line: ${anchored.order} vs ${noisy.order}`);
});

test('E3: Byzantine breakdown sits at one third of the membership', () => {
  assert.equal(exp('E3').run({ liars: 60 }, 'q-1').broken, 0);
  assert.equal(exp('E3').run({ liars: 66 }, 'q-1').broken, 0);
  const over = exp('E3').run({ liars: 67 }, 'q-1');
  assert.equal(over.broken, 1);
  assert.equal(over.entries_late, 0);
});

test('E4: a merge conflict ends differently in different cosmologies', () => {
  const end = (cosmology) => exp('E4').run({ cosmology }, 'q-1');
  assert.equal(end('gossip-plurality').outcome, 'stalemate');
  assert.deepEqual([end('gossip-median').outcome, end('gossip-median').winner_side], ['winner', 'east']);
  assert.equal(end('pbft').outcome, 'winner');
  assert.equal(end('raft').west_holders + end('raft').east_holders >= 190, true);
});

test('E5: gossip forgets every whisper, the Senate needs about one whisper, the Monarchy a handful', () => {
  const at = (protocol, bucket) => exp('E5').run({ protocol, bucket }, 'q-1');
  for (const bucket of ['periphery', 'middle', 'hub']) {
    assert.equal(at('gossip', bucket).flipped, 0, `gossip ${bucket}`);
    assert.equal(at('gossip', bucket).whispers, 12);
    assert.deepEqual([at('paxos', bucket).flipped, at('paxos', bucket).whispers <= 3], [1, true], `paxos ${bucket}`);
    const raft = at('raft', bucket);
    assert.ok(raft.flipped === 1 && raft.whispers >= 2 && raft.whispers <= 6, `raft ${bucket}: ${raft.whispers}`);
  }
  assert.ok(at('paxos', 'hub').centrality > at('paxos', 'periphery').centrality);
});

test('runExperiment: one row per condition and seed, progress is reported, same link same CSV', () => {
  const calls = [];
  const a = runExperiment('E4', { seeds: 2 }, (done, total) => calls.push([done, total]));
  assert.equal(a.rows.length, 14);
  assert.deepEqual(calls.at(-1), [14, 14]);
  assert.equal(calls.length, 14);
  assert.deepEqual(a.rows.slice(0, 2).map((r) => r.seed), ['q-1', 'q-2']);
  const b = runExperiment('E4', { seeds: 2 });
  assert.equal(b.csv, a.csv);
  assert.equal(fingerprint(b.csv), fingerprint(a.csv));
  const other = runExperiment('E4', { seeds: 2, prefix: 'z' });
  assert.notEqual(other.csv, a.csv);
  assert.equal(a.csv.split('\n')[0], 'cosmology,seed,outcome,winner_side,top_value,top_share,west_holders,east_holders,domains');
});

test('every experiment summarises into a chart and a table the screen can draw', () => {
  for (const e of experiments) {
    const { summary } = runExperiment(e.id, { seeds: 1 });
    const { chart, table } = summary;
    assert.ok(['bars', 'line', 'heatmap'].includes(chart.kind) && chart.title, e.id);
    if (chart.kind === 'heatmap') {
      assert.equal(chart.values.length, chart.ys.length);
      assert.ok(chart.values.every((row) => row.length === chart.xs.length && row.every(Number.isFinite)));
      assert.ok(chart.words.every((row) => row.length === chart.xs.length));
    } else if (chart.kind === 'bars') {
      assert.ok(chart.series.every((s) => s.values.length === chart.groups.length && s.values.every(Number.isFinite)), e.id);
    } else assert.ok(chart.series.every((s) => s.values.length === chart.xs.length && s.values.every(Number.isFinite)));
    assert.ok(table.rows.length && table.rows.every((r) => r.length === table.head.length), e.id);
  }
});

test('the command line gives the same CSV as the library', () => {
  const out = execFileSync('node', ['scripts/experiment.js', 'E4', '--seeds', '1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(out, runExperiment('E4', { seeds: 1 }).csv);
  assert.throws(() => execFileSync('node', ['scripts/experiment.js', 'E9'], { stdio: 'ignore' }));
});
