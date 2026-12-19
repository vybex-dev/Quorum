import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/sim/config.js';
import { createRng } from '../src/sim/rng.js';
import { createWorld, tickWorld, kick } from '../src/sim/world.js';
import { stateHash } from '../src/sim/metrics.js';
import { plurality, median } from '../src/sim/protocols/gossip.js';

const run = (overrides, ticks = 5000) => {
  const world = createWorld(makeConfig(overrides));
  for (let i = 0; i < ticks; i++) tickWorld(world);
  return world;
};

test('rng repeats for the same seed and stays in [0,1)', () => {
  const a = createRng('s'), b = createRng('s');
  for (let i = 0; i < 1000; i++) {
    const v = a.float();
    assert.equal(v, b.float());
    assert.ok(v >= 0 && v < 1);
  }
});

test('voting rules', () => {
  assert.equal(plurality([3, 3, 7, 7], 7, createRng('t')), 7);
  assert.equal(plurality([1, 4, 4], 1, createRng('t')), 4);
  assert.equal(median([9, 1, 5]), 5);
});

for (const rule of ['plurality', 'median']) {
  test(`same seed gives identical hash after 5000 ticks (${rule})`, () => {
    assert.equal(stateHash(run({ protocol: { rule } })), stateHash(run({ protocol: { rule } })));
  });
}

test('different seeds give different states', () => {
  assert.notEqual(stateHash(run({ seed: 'a' })), stateHash(run({ seed: 'b' })));
});

test('objects stay finite and inside the world', () => {
  for (const o of run({}).objects) {
    assert.ok(o.x >= o.r && o.x <= 1600 - o.r && o.y >= o.r && o.y <= 900 - o.r);
  }
});

test('zealots never change belief', () => {
  const start = createWorld(makeConfig());
  const end = run({}, 600);
  start.agents.zealot.forEach((z, i) => {
    if (z) assert.equal(end.agents.belief[0][i], start.agents.belief[0][i]);
  });
});

test('replaying the input log reproduces the hash', () => {
  const a = createWorld(makeConfig());
  for (let i = 0; i < 900; i++) { if (i === 300) kick(a); tickWorld(a); }
  const b = createWorld(makeConfig());
  for (let i = 0; i < 900; i++) {
    for (const input of a.inputs) if (input.tick === b.tick) kick(b);
    tickWorld(b);
  }
  assert.equal(stateHash(a), stateHash(b));
});
