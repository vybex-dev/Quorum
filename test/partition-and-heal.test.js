import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld, cut, heal } from '../src/sim/world.js';
import { stateHash } from '../src/sim/metrics.js';

const advance = (world, ticks) => { for (let i = 0; i < ticks; i++) tickWorld(world); return world; };
const quiet = (overrides = {}) => createWorld(makeConfig({ events: [], ...overrides }));
const crossing = (w) => w.graph.flatMap((links, i) => links.filter((l) => (w.agents.x[i] < 800) !== (w.agents.x[l.to] < 800)));

test('scheduled cut and heal fire at their ticks', () => {
  const w = createWorld(makeConfig({ events: [{ tick: 10, type: 'partition', cut: { x: 800 } }, { tick: 20, type: 'heal' }] }));
  advance(w, 10);
  assert.equal(w.groups.sizes.length, 1);
  advance(w, 1);
  assert.ok(w.groups.sizes.length >= 2);
  assert.ok(crossing(w).every((l) => !l.up));
  advance(w, 10);
  assert.equal(w.groups.sizes.length, 1);
  assert.ok(crossing(w).every((l) => l.up));
});

test('after a cut, nothing on one side can affect the other', () => {
  // Median voting draws the same random numbers whatever the values are.
  const make = () => advance(quiet({ protocol: { rule: 'median' } }), 120);
  const a = make(), b = make();
  cut(a); cut(b);
  advance(a, 6); advance(b, 6); // let pre-cut messages age out
  advance(a, 24); advance(b, 24);
  const east = [...b.agents.x.keys()].filter((i) => b.agents.x[i] >= 800);
  for (const i of east) {
    b.agents.belief[0][i] = 31;
    for (const slot of b.history) slot[0][i] = 31;
  }
  advance(a, 600); advance(b, 600);
  for (let i = 0; i < 200; i++) {
    if (a.agents.x[i] < 800) assert.equal(a.agents.belief[0][i], b.agents.belief[0][i]);
  }
  assert.ok(east.some((i) => a.agents.belief[0][i] !== b.agents.belief[0][i]));
});

test('after a heal, influence crosses the line again', () => {
  const w = quiet({ protocol: { rule: 'median', mutation: 0 } });
  cut(w);
  w.agents.x.forEach((x, i) => { w.agents.belief[0][i] = x < 800 ? 0 : 31; });
  for (const slot of w.history) slot[0].set(w.agents.belief[0]);
  advance(w, 600);
  const count = () => w.agents.belief[0].filter((v, i) => v !== (w.agents.x[i] < 800 ? 0 : 31)).length;
  assert.equal(count(), 0);
  heal(w);
  advance(w, 600);
  assert.ok(count() > 0);
});

test('manual cut and heal replay from the input log', () => {
  const a = quiet();
  for (let i = 0; i < 900; i++) { if (i === 200) cut(a); if (i === 600) heal(a); tickWorld(a); }
  const b = createWorld(makeConfig({ events: a.inputs }));
  advance(b, 900);
  assert.equal(stateHash(a), stateHash(b));
});

test('default schedule stays deterministic through cut and heal', () => {
  const run = () => stateHash(advance(createWorld(makeConfig()), 9600));
  assert.equal(run(), run());
});
