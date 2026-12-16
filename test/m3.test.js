import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld, cut, heal } from '../src/sim/world.js';
import { stateHash } from '../src/sim/metrics.js';

const make = (name, extra = {}) => createWorld(makeConfig({ events: [], protocol: { name }, ...extra }));
const steps = (w, n) => { for (let i = 0; i < n * 6; i++) tickWorld(w); return w; };
const west = (w) => [...w.agents.x.keys()].filter((i) => w.agents.x[i] < 1000);
const east = (w) => [...w.agents.x.keys()].filter((i) => w.agents.x[i] >= 1000);
const law = (w, i) => `${w.agents.committed[0][i]},${w.agents.committed[1][i]}`;

for (const name of ['raft', 'paxos']) {
  test(`${name}: a whole network agrees on new values`, () => {
    const w = steps(make(name), 1500);
    assert.ok(w.chosen.size > 0);
    assert.ok(new Set(west(w).concat(east(w)).map((i) => law(w, i))).size <= 3);
  });

  test(`${name}: safety holds with lost messages and repeated cuts`, () => {
    for (let s = 0; s < 4; s++) {
      const w = make(name, { seed: `safe-${s}`, network: { drop: 0.1 } });
      for (const x of [800, 1000, 500, 800]) {
        steps(w, 200); cut(w, x); steps(w, 200); heal(w);
      }
      assert.equal(w.violations, 0, `seed ${s}`);
    }
  });

  test(`${name}: the minority freezes and the majority continues`, () => {
    const w = steps(make(name), 600);
    cut(w, 1000);
    steps(w, 200); // let in-flight messages and anti-entropy settle
    const frozen = east(w).map((i) => law(w, i));
    assert.ok(east(w).length < 101);
    const before = w.chosen.size;
    steps(w, 1500);
    assert.deepEqual(east(w).map((i) => law(w, i)), frozen);
    assert.ok(w.chosen.size > before);
  });

  test(`${name}: after a heal every agent ends on the same law`, () => {
    const w = steps(make(name), 600);
    cut(w, 1000); steps(w, 600); heal(w); steps(w, 600);
    w.config.protocol.mutation = 0;
    w.config.protocol.proposeRate = 0;
    steps(w, 600);
    assert.equal(new Set([...w.agents.x.keys()].map((i) => law(w, i))).size, 1);
    assert.equal(w.violations, 0);
  });

  test(`${name}: same seed gives the same hash`, () => {
    const run = () => stateHash(createAndRun(name));
    assert.equal(run(), run());
  });
}

function createAndRun(name) {
  const w = createWorld(makeConfig({ protocol: { name } }));
  for (let i = 0; i < 9600; i++) tickWorld(w);
  return w;
}

test('raft: at most one leader per term', () => {
  const w = make('raft');
  const leaderOfTerm = new Map();
  for (let s = 0; s < 1500; s++) {
    steps(w, 1);
    if (s === 500) cut(w, 800);
    if (s === 1000) heal(w);
    w.protocol.terms().forEach(([role, term], i) => {
      if (role !== 'leader') return;
      assert.equal(leaderOfTerm.get(term) ?? i, i);
      leaderOfTerm.set(term, i);
    });
  }
});

test('split-brain lets the minority keep deciding', () => {
  const w = steps(make('raft', { protocol: { name: 'raft', splitBrain: true } }), 600);
  cut(w, 1000);
  steps(w, 1000);
  assert.ok(w.protocol.leaders().some((i) => w.agents.x[i] >= 1000));
});
