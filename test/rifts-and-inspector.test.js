import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld } from '../src/sim/world.js';
import { computeRifts } from '../src/sim/rifts.js';
import { inspectAgent } from '../src/sim/inspect.js';
import { stateHash } from '../src/sim/metrics.js';

const rifts = (w) => computeRifts(w.field, w.agents.committed, w.laws, w.config.rifts.weights);

test('no rifts when all committed values match', () => {
  const w = createWorld(makeConfig());
  w.agents.committed.forEach((c) => c.fill(5));
  const r = rifts(w);
  assert.equal(r.length, 0);
  assert.ok(r.stress.every((s) => s === 0));
});

test('rifts appear at a difference and disappear when it is removed', () => {
  const w = createWorld(makeConfig());
  w.agents.committed.forEach((c) => c.fill(0));
  w.agents.x.forEach((x, i) => { if (x > 800) w.agents.committed[0][i] = 31; });
  const r = rifts(w);
  assert.ok(r.length > 0);
  for (const [c, row, vertical, strength] of r.edges) {
    const right = row * w.field.cols + c, left = right - (vertical ? 1 : w.field.cols);
    assert.notEqual(w.agents.committed[0][w.field.owner[left]], w.agents.committed[0][w.field.owner[right]]);
    assert.equal(strength, 1);
  }
  w.agents.committed[0].fill(31);
  assert.equal(rifts(w).length, 0);
});

test('inspector messages explain the last vote of a fully persuadable agent', () => {
  const w = createWorld(makeConfig({ protocol: { rule: 'median', mutation: 0, sample: 0 } }));
  w.agents.zealot[3] = 0;
  w.agents.persuadability[3] = 1;
  for (let i = 0; i < 60; i++) tickWorld(w);
  const before = w.agents.belief[0][3]; // no vote since tick 54
  tickWorld(w); // tick 60 is a vote
  const seen = inspectAgent(w, 3);
  assert.equal(seen.heard.length, w.graph[3].length);
  const values = [before, ...seen.heard.map((m) => m.values[0])].sort((a, b) => a - b);
  assert.equal(seen.belief[0], values[values.length >> 1]);
});

test('computing rifts and inspecting do not change the state', () => {
  const w = createWorld(makeConfig());
  for (let i = 0; i < 100; i++) tickWorld(w);
  const hash = stateHash(w);
  rifts(w);
  inspectAgent(w, 0);
  assert.equal(stateHash(w), hash);
});
