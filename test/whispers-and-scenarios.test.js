import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig, LAW, LAWS } from '../src/sim/config.js';
import { createWorld, tickWorld, whisper, kick, cut, heal, replayInput, WHISPER_COOLDOWN } from '../src/sim/world.js';
import { startScenario, updateSession, scenarios, score, GOAL_SHARE, HOLD_TICKS } from '../src/sim/scenarios.js';
import { stateHash } from '../src/sim/metrics.js';
import { protocols } from '../src/sim/protocols/index.js';

const quiet = (extra = {}) => createWorld(makeConfig({ events: [], protocol: { mutation: 0, ...extra.protocol }, ...extra, ...(extra.protocol ? { protocol: { mutation: 0, ...extra.protocol } } : {}) }));
const run = (w, ticks) => { for (let i = 0; i < ticks; i++) tickWorld(w); return w; };
const settled = (w, level) => { for (const b of [...w.agents.belief, ...w.agents.committed]) b.fill(level); return w; };

test('whisper: adoption follows persuadability, and zealots never listen', () => {
  const w = quiet();
  w.agents.persuadability.fill(1);
  w.agents.zealot.fill(0);
  w.agents.zealot[7] = 1;
  const before = w.agents.belief[0][3];
  const target = (before + 5) % 32;
  assert.deepEqual(whisper(w, 3, 0, target), { ok: true, adopted: true });
  assert.equal(w.agents.belief[0][3], target);
  w.tick += WHISPER_COOLDOWN;
  assert.equal(whisper(w, 7, 0, 9).adopted, false);
  w.tick += WHISPER_COOLDOWN;
  w.agents.persuadability[4] = 0;
  const kept = w.agents.belief[0][4];
  assert.equal(whisper(w, 4, 0, (kept + 1) % 32).adopted, false);
  assert.equal(w.agents.belief[0][4], kept);
});

test('whisper: about as many are adopted as the persuadability says', () => {
  const w = quiet();
  w.agents.persuadability.fill(0.3);
  w.agents.zealot.fill(0);
  let adopted = 0;
  for (let i = 0; i < 400; i++) { w.tick += WHISPER_COOLDOWN; adopted += whisper(w, i % 200, 0, 1).adopted ? 1 : 0; }
  assert.ok(adopted > 90 && adopted < 150, `adopted ${adopted} of 400`);
});

test('whisper: one at a time, with a cooldown of 120 ticks', () => {
  const w = quiet();
  assert.equal(whisper(w, 1, 0, 3).ok, true);
  const second = whisper(w, 2, 0, 3);
  assert.deepEqual([second.ok, second.reason, second.wait], [false, 'cooldown', 120]);
  run(w, 119);
  assert.equal(whisper(w, 2, 0, 3).ok, false);
  run(w, 1);
  assert.equal(whisper(w, 2, 0, 3).ok, true);
  assert.equal(w.inputs.filter((e) => e.type === 'whisper').length, 2, 'refused whispers are not logged');
});

test('whisper: nonsense is refused and changes nothing', () => {
  const w = quiet();
  const hash = stateHash(w);
  for (const args of [[-1, 0, 0], [200, 0, 0], [0, 5, 0], [0, 0, 32], [0, 4, 2], [0, 0, 1.5], [0, 0, -1]]) {
    assert.equal(whisper(w, ...args).reason, 'invalid', args.join());
  }
  assert.equal(stateHash(w), hash);
  assert.equal(w.inputs.length, 0);
});

test('whisper: a whispered agent must wait for the vote before it commits (belief, not law, changes)', () => {
  const w = settled(quiet({ protocol: { name: 'paxos' } }), 3);
  w.agents.persuadability.fill(1);
  whisper(w, 10, 0, 20);
  assert.equal(w.agents.belief[0][10], 20);
  assert.equal(w.agents.committed[0][10], 3);
});

test('how far a whisper spreads is up to the protocol: gossip forgets it, the Senate acts on it', () => {
  const lone = (name) => {
    const w = settled(quiet({ protocol: { name, proposeRate: 3 }, agents: { zealotRatio: 0 } }), 3);
    w.agents.persuadability.fill(1);
    whisper(w, 100, 0, 20);
    run(w, 3000);
    return w;
  };
  const gossip = lone('gossip');
  assert.equal(gossip.agents.committed[0].filter((v) => v === 20).length, 0);
  assert.equal(gossip.agents.belief[0][100], 3, 'the lone heretic was talked out of it');
  const senate = lone('paxos');
  assert.ok(senate.agents.committed[0].filter((v) => v === 20).length > 190);
});

test('replaying the input log reproduces the hash: whispers, kicks, a cut and a heal', () => {
  const a = createWorld(makeConfig({ events: [] }));
  const script = { 100: () => whisper(a, 5, 1, 9), 300: () => kick(a), 400: () => cut(a, 900), 700: () => whisper(a, 80, 0, 4), 1200: () => heal(a) };
  for (let i = 0; i < 1500; i++) { script[i]?.(); tickWorld(a); }
  const b = createWorld(makeConfig({ events: [] }));
  for (let i = 0; i < 1500; i++) {
    for (const input of a.inputs) if (input.tick === b.tick) replayInput(b, input);
    tickWorld(b);
  }
  assert.equal(a.inputs.length, 5);
  assert.equal(stateHash(a), stateHash(b));
});

test('every cosmology commits all five laws, whatever the level', () => {
  for (const name of ['raft', 'paxos', 'pbft']) {
    const w = quiet({ protocol: { name }, agents: { zealotRatio: 0 } });
    const want = [7, 9, 5, 20, 1];
    want.forEach((v, l) => { w.agents.belief[l].fill(v); });
    run(w, 6 * 1500);
    want.forEach((v, l) => assert.ok(w.agents.committed[l].every((c) => c === v), `${name} ${LAWS[l]}`));
  }
});

test('Raft starts from what its agents already treat as law, so a settled world has no glitch', () => {
  const w = settled(quiet({ protocol: { name: 'raft' } }), 1);
  w.protocol = protocols.raft(); // restart from the prepared state, as the scenarios do
  w.protocol.init(w);
  run(w, 6 * 400);
  assert.equal(w.flips, 0);
});

test('a patient player scores far higher than the impatient bot: one whisper is enough in the Senate', () => {
  const { world, session } = startScenario('lone-prophet');
  world.agents.persuadability.fill(1);
  const first = [...world.graph.keys()].find((i) => !world.agents.zealot[i]);
  whisper(world, first, LAW.gravity_angle, 8);
  while (session.status === 'playing') { tickWorld(world); updateSession(session, world); }
  assert.equal(session.status, 'won');
  assert.equal(session.whispers, 1);
  assert.ok(session.result.score > 850, `score ${session.result.score}`);
});

test('score: 1000 less 2 a second, 75 a whisper, 1 a collateral cell, never below 0', () => {
  assert.equal(score({ seconds: 10, whispers: 2, collateral: 5 }), 825);
  assert.equal(score({ seconds: 600, whispers: 20, collateral: 0 }), 0);
});

test('there are five scenarios, each with a goal on a real law and a time limit', () => {
  assert.equal(scenarios.length, 5);
  for (const sc of scenarios) {
    assert.ok(sc.title && sc.brief && sc.goal && sc.hint);
    assert.ok(sc.target.law in LAW && sc.seconds > 0);
  }
  assert.equal(new Set(scenarios.map((s) => s.id)).size, 5);
});

// A sensible player: whisper the most persuadable agent that is not yet on the target, favouring believers of the ruling
// level. In Frozen Realm only the larger side counts until the network is healed.
function play(id, seed, { idle = false } = {}) {
  const { world, session } = startScenario(id, seed);
  const { law, level } = session.scenario.target, l = LAW[law];
  let healed = false;
  while (session.status === 'playing') {
    tickWorld(world);
    updateSession(session, world);
    if (idle || world.tick % 6 !== 0) continue;
    const ruling = world.agents.committed[l][0];
    const pool = [...world.graph.keys()].filter((i) => world.agents.belief[l][i] !== level && !world.agents.zealot[i] && world.agents.honest[i]
      && (id !== 'frozen-realm' || healed || world.agents.x[i] >= 700));
    pool.sort((a, b) => (world.agents.belief[l][b] === ruling) - (world.agents.belief[l][a] === ruling) || world.agents.persuadability[b] - world.agents.persuadability[a] || a - b);
    if (pool.length) whisper(world, pool[0], l, level);
    if (id === 'frozen-realm' && !healed) {
      const east = [...world.graph.keys()].filter((i) => world.agents.x[i] >= 700);
      if (east.filter((i) => world.agents.committed[l][i] === level).length / east.length > 0.95) { heal(world); healed = true; }
    }
  }
  return { world, session };
}

for (const sc of scenarios) {
  test(`${sc.id}: nothing happens if the Prophet stays silent`, () => {
    const { session } = play(sc.id, undefined, { idle: true });
    assert.equal(session.status, 'lost');
    assert.equal(session.result.score, 0);
    assert.equal(session.whispers, 0);
  });

  test(`${sc.id}: a player who whispers sensibly wins, on several seeds`, () => {
    for (const seed of [undefined, 'a', 'b']) {
      const { session } = play(sc.id, seed);
      assert.equal(session.status, 'won', `seed ${seed}`);
      assert.ok(session.result.seconds < sc.seconds && session.result.score >= 0 && session.result.score < 1000, `seed ${seed}`);
      assert.equal(session.result.collateral, 0, `seed ${seed}: the untouched laws stay calm`);
    }
  });

  test(`${sc.id}: the same play gives the same result and the same universe`, () => {
    const a = play(sc.id), b = play(sc.id);
    assert.deepEqual(a.session.result, b.session.result);
    assert.equal(stateHash(a.world), stateHash(b.world));
  });
}

test('winning needs the goal held for three seconds without a break', () => {
  const { world, session } = startScenario('lone-prophet');
  const l = LAW.gravity_angle;
  world.agents.committed[l].fill(8);
  for (let t = 0; t < HOLD_TICKS - 1; t++) { world.tick = t; updateSession(session, world); }
  assert.equal(session.status, 'playing');
  world.agents.committed[l].fill(0); // a flicker breaks the run
  world.tick = HOLD_TICKS; updateSession(session, world);
  assert.equal(session.heldSince, null);
  world.agents.committed[l].fill(8);
  for (let t = 1000; t <= 1000 + HOLD_TICKS; t++) { world.tick = t; updateSession(session, world); }
  assert.equal(session.status, 'won');
  assert.equal(session.result.seconds, 1000 / 60, 'time is when the final unbroken run began');
});

test('the goal is 95% of eligible agents, and liars do not count in Byzantine Invasion', () => {
  const { world, session } = startScenario('byzantine-invasion');
  const l = LAW.gravity_strength;
  world.agents.committed[l].fill(0);
  for (let i = 0; i < 200; i++) if (!world.agents.honest[i]) world.agents.committed[l][i] = 31;
  world.tick = 0; updateSession(session, world);
  assert.equal(session.share, 1);
  const honest = [...world.graph.keys()].filter((i) => world.agents.honest[i]);
  for (const i of honest.slice(0, Math.ceil(honest.length * (1 - GOAL_SHARE)) + 1)) world.agents.committed[l][i] = 12;
  world.tick = 1; updateSession(session, world);
  assert.ok(session.share < GOAL_SHARE);
});

test('collateral counts rifts on laws other than the target', () => {
  const { world, session } = startScenario('lone-prophet');
  world.tick = 0; updateSession(session, world);
  assert.equal(session.collateral, 0);
  for (let i = 0; i < 100; i++) world.agents.committed[LAW.friction][i] = 20;
  world.tick = 30; updateSession(session, world);
  assert.ok(session.collateral > 0);
  for (let i = 0; i < 100; i++) world.agents.committed[LAW.gravity_angle][i] = 8; // the target law is never collateral
  const kept = session.collateral;
  world.tick = 60; updateSession(session, world);
  assert.ok(session.collateral >= kept);
});

test('Frozen Realm: the cut-off minority keeps the old law until the network heals', () => {
  const { world, session } = startScenario('frozen-realm');
  const l = LAW.speed_limit;
  world.agents.persuadability.fill(1);
  const east = [...world.graph.keys()].filter((i) => world.agents.x[i] >= 700 && !world.agents.zealot[i]);
  whisper(world, east[0], l, 0);
  for (let t = 0; t < 2400; t++) tickWorld(world);
  const side = (west) => [...world.graph.keys()].filter((i) => (world.agents.x[i] < 700) === west);
  assert.ok(side(false).filter((i) => world.agents.committed[l][i] === 0).length > 100, 'the larger side passed the law');
  assert.equal(side(true).filter((i) => world.agents.committed[l][i] === 0).length, 0, 'the minority is frozen');
  assert.equal(session.status, 'playing');
  heal(world);
  for (let t = 0; t < 1500; t++) { tickWorld(world); updateSession(session, world); }
  assert.equal(session.status, 'won');
});

test('scenarios allow only what the story needs: nothing is hard-wired to leak between runs', () => {
  const a = startScenario('swing-vote'), b = startScenario('swing-vote');
  assert.equal(stateHash(a.world), stateHash(b.world));
  assert.notEqual(stateHash(a.world), stateHash(startScenario('swing-vote', 'other').world));
});
