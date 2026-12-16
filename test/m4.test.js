import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld, cut, heal } from '../src/sim/world.js';
import { protocols } from '../src/sim/protocols/index.js';
import { stateHash } from '../src/sim/metrics.js';

const make = (liarRatio = 0, extra = {}) => createWorld(makeConfig({ events: [], protocol: { name: 'pbft' }, agents: { liarRatio }, ...extra }));
const steps = (w, n) => { for (let i = 0; i < n * 6; i++) tickWorld(w); return w; };
const honestIds = (w) => [...w.agents.x.keys()].filter((i) => w.agents.honest[i]);
const law = (w, i) => `${w.agents.committed[0][i]},${w.agents.committed[1][i]}`;
// Force particular agents to be liars (e.g. the first primaries), then restart the protocol.
const withLiars = (w, ids) => { ids.forEach((i) => { w.agents.honest[i] = 0; }); w.protocol = protocols.pbft(); w.protocol.init(w); return w; };

test('liar count is exact and liar-free worlds are untouched', () => {
  assert.equal(make(0.25).agents.honest.filter((h) => !h).length, 50);
  assert.equal(make(0).agents.honest.every(Boolean), true);
});

test('pbft: an honest network executes entries and agrees', () => {
  const w = steps(make(0), 1200);
  assert.ok(Math.max(...w.protocol.applied()) > 5);
  assert.ok(new Set(honestIds(w).map((i) => law(w, i))).size <= 3);
  assert.equal(w.violations, 0);
});

test('pbft: below a third of liars it still makes progress and stays safe', () => {
  for (let s = 0; s < 3; s++) {
    const w = steps(make(0.3, { seed: `ok-${s}` }), 1500);
    assert.ok(Math.max(...w.protocol.applied()) > 5, `seed ${s}`);
    assert.equal(w.violations, 0, `seed ${s}`);
  }
});

test('pbft: above a third of liars nothing more is ever committed', () => {
  for (let s = 0; s < 3; s++) {
    const w = steps(make(0.36, { seed: `bad-${s}` }), 1500);
    assert.equal(Math.max(...w.protocol.applied()), 0, `seed ${s}`);
  }
});

test('pbft: the breakdown sits at one third (66 liars of 200 work, 67 do not)', () => {
  const progress = (liars) => Math.max(...steps(make(liars / 200, { seed: 'edge' }), 1500).protocol.applied());
  assert.ok(progress(66) > 0);
  assert.equal(progress(67), 0);
});

test('pbft: liar primaries are voted out by view changes', () => {
  const w = withLiars(make(0.1), [0, 1, 2]);
  steps(w, 2500);
  const views = honestIds(w).map((i) => w.protocol.views()[i]);
  assert.ok(Math.min(...views) >= 3);
  assert.ok(Math.max(...w.protocol.applied()) > 5);
  assert.equal(w.violations, 0);
});

test('pbft: safety under liars, lost messages and repeated cuts', () => {
  for (let s = 0; s < 3; s++) {
    const w = withLiars(make(0.25, { seed: `safe-${s}`, network: { drop: 0.05 } }), [0]);
    for (const x of [800, 1000, 500]) { steps(w, 150); cut(w, x); steps(w, 250); heal(w); }
    steps(w, 300);
    assert.equal(w.violations, 0, `seed ${s}`);
  }
});

test('pbft: the minority freezes, the majority continues, a heal catches up', () => {
  const w = steps(make(0), 600);
  cut(w, 1200); // PBFT needs more than two thirds, so the majority side must hold at least 134 of 200
  steps(w, 200);
  const east = honestIds(w).filter((i) => w.agents.x[i] >= 1200);
  assert.ok(east.length < 66 && east.length > 5);
  const frozen = east.map((i) => law(w, i));
  const before = Math.max(...w.protocol.applied());
  steps(w, 1500);
  assert.deepEqual(east.map((i) => law(w, i)), frozen);
  assert.ok(Math.max(...w.protocol.applied()) > before);
  heal(w);
  w.config.protocol.mutation = 0;
  steps(w, 1200);
  assert.equal(new Set(honestIds(w).map((i) => law(w, i))).size, 1);
  assert.equal(w.violations, 0);
});

test('pbft: same seed gives the same hash, with liars', () => {
  const run = () => { const w = make(0.2); for (let i = 0; i < 6 * 800; i++) tickWorld(w); return stateHash(w); };
  assert.equal(run(), run());
});
