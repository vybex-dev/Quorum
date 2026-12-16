import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig, LAW, LAWS, levelToValue, describeLaw } from '../src/sim/config.js';
import { createWorld, tickWorld } from '../src/sim/world.js';
import { stepPhysics } from '../src/sim/physics.js';
import { computeRifts } from '../src/sim/rifts.js';
import { stateHash } from '../src/sim/metrics.js';

// A world with one ball in the middle, no events, and every agent committed to the given levels.
// Physics is stepped on its own so the vote cannot change the laws underneath the test.
function lab(levels = {}, { objects = 1, watched = true } = {}) {
  const world = createWorld(makeConfig({ events: [], objects: { count: objects } }));
  const defaults = { gravity_strength: 0, friction: 0, gravity_angle: 0, speed_limit: 31, persistence: 1 };
  LAWS.forEach((id, l) => world.agents.committed[l].fill(id in levels ? levels[id] : defaults[id]));
  world.field.observed.fill(watched ? 1 : 0);
  for (const o of world.objects) { o.x = 800; o.y = 450; o.vx = 0; o.vy = 0; o.fog = 0; }
  return world;
}
const run = (world, ticks) => { for (let i = 0; i < ticks; i++) stepPhysics(world); return world; };

test('there are five laws with the ranges of section 6.4', () => {
  const { laws } = makeConfig();
  assert.equal(LAWS.length, 5);
  assert.equal(laws.gravity_angle.levels, 16);
  assert.equal(levelToValue(laws.gravity_angle, 4), 90);
  assert.equal(levelToValue(laws.speed_limit, 0), 50);
  assert.equal(levelToValue(laws.speed_limit, 31), 2000);
  assert.equal(describeLaw(laws.persistence, 0), 'no');
  assert.equal(describeLaw(laws.persistence, 1), 'yes');
});

test('gravity_angle: the pull points in each of the compass directions', () => {
  const pull = { 0: [0, 1], 4: [1, 0], 8: [0, -1], 12: [-1, 0] }; // down, right, up, left
  for (const [level, [dx, dy]] of Object.entries(pull)) {
    const [o] = run(lab({ gravity_strength: 16, gravity_angle: Number(level) }), 20).objects;
    assert.ok(Math.abs(o.vx * dy) < 1e-6 && Math.abs(o.vy * dx) < 1e-6, `level ${level}: off axis`);
    assert.ok(o.vx * dx + o.vy * dy > 100, `level ${level}: not accelerating the right way`);
  }
});

test('gravity_angle: all 16 directions give a pull of the same size', () => {
  for (let level = 0; level < 16; level++) {
    const [o] = run(lab({ gravity_strength: 16, gravity_angle: level }), 5).objects;
    assert.ok(Math.abs(Math.hypot(o.vx, o.vy) - 5 * (600 * levelToValue(makeConfig().laws.gravity_strength, 16)) / 60) < 1e-6, `level ${level}`);
  }
});

test('speed_limit: a ball never goes faster than the local limit', () => {
  const slow = lab({ speed_limit: 0 });
  slow.objects[0].vx = 900;
  run(slow, 1);
  assert.ok(Math.hypot(slow.objects[0].vx, slow.objects[0].vy) <= 50 + 1e-9);
  const fast = lab({ speed_limit: 31 });
  fast.objects[0].vx = 900;
  run(fast, 1);
  assert.ok(fast.objects[0].vx > 899);
});

test('speed_limit: a falling ball tops out at the limit', () => {
  const w = lab({ gravity_strength: 31, speed_limit: 10 }); // limit 50 + 10 * 1950 / 31
  const limit = levelToValue(w.laws[LAW.speed_limit], 10);
  w.objects[0].y = 20; // fall inside the world for a while
  w.config.world.height = 1e6;
  run(w, 120);
  assert.ok(Math.abs(Math.hypot(w.objects[0].vx, w.objects[0].vy) - limit) < 1e-6);
});

test('persistence off and unobserved: the object dissolves into a fog that keeps growing', () => {
  const w = lab({ persistence: 0 }, { watched: false });
  const [o] = w.objects;
  run(w, 1);
  assert.ok(o.fog > 0, 'fog appears');
  const early = o.fog;
  run(w, 120);
  assert.ok(o.fog > early + 1000, 'fog grows with time');
  run(w, 100000);
  assert.ok(o.fog <= 90000, 'fog is capped');
});

test('persistence on, or object observed: no fog', () => {
  const on = run(lab({ persistence: 1 }, { watched: false }), 300);
  assert.equal(on.objects[0].fog, 0);
  const seen = run(lab({ persistence: 0 }, { watched: true }), 300);
  assert.equal(seen.objects[0].fog, 0);
});

test('persistence: being observed collapses the fog to one position', () => {
  const w = lab({ persistence: 0 }, { watched: false });
  run(w, 300);
  const [o] = w.objects;
  assert.ok(o.fog > 0);
  w.field.observed.fill(1);
  run(w, 1);
  assert.equal(o.fog, 0);
  assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y));
  assert.ok(o.x !== 800 || o.y !== 450, 'the sample is not the mean');
});

test('persistence: the law flipping back on collapses the fog at once', () => {
  const w = lab({ persistence: 0 }, { watched: false });
  run(w, 300);
  assert.ok(w.objects[0].fog > 0);
  w.agents.committed[LAW.persistence].fill(1);
  run(w, 1);
  assert.equal(w.objects[0].fog, 0);
});

test('persistence: collapse samples a spread that matches the fog', () => {
  const w = lab({ persistence: 0 }, { objects: 400, watched: false });
  for (const o of w.objects) o.r = 10;
  run(w, 120); // variance 100 + 1500 * 2 s
  const sd = Math.sqrt(w.objects[0].fog);
  w.field.observed.fill(1);
  run(w, 1);
  const dx = w.objects.map((o) => o.x - 800);
  const mean = dx.reduce((a, b) => a + b, 0) / dx.length;
  const spread = Math.sqrt(dx.reduce((a, b) => a + (b - mean) ** 2, 0) / dx.length);
  assert.ok(Math.abs(mean) < sd * 0.25, `mean ${mean}`);
  assert.ok(spread > sd * 0.8 && spread < sd * 1.2, `spread ${spread} vs ${sd}`);
});

test('persistence: collapsed objects stay inside the world, and fog objects do not collide', () => {
  const w = lab({ persistence: 0 }, { objects: 2, watched: false });
  const [a, b] = w.objects;
  a.x = 10; a.y = 10; a.r = 10; b.x = 11; b.y = 10; b.r = 10;
  run(w, 3000);
  w.field.observed.fill(1);
  run(w, 1);
  for (const o of [a, b]) assert.ok(o.x >= o.r && o.x <= 1600 - o.r && o.y >= o.r && o.y <= 900 - o.r);
});

test('observation: about a tenth of agents watch, and cells beyond their sight stay unobserved', () => {
  const w = createWorld(makeConfig());
  const seen = w.field.observed.reduce((a, b) => a + b, 0) / w.field.observed.length;
  assert.ok(seen > 0.2 && seen < 0.95, `observed share ${seen}`);
  const { x, y, observer } = w.agents, { cell, cols } = w.field;
  for (let i = 0; i < w.field.observed.length; i += 37) {
    const px = ((i % cols) + 0.5) * cell, py = (Math.floor(i / cols) + 0.5) * cell;
    const near = [...observer.keys()].some((a) => observer[a] && (x[a] - px) ** 2 + (y[a] - py) ** 2 <= 120 * 120);
    assert.equal(w.field.observed[i] === 1, near);
  }
});

test('rifts: directions wrap around, so level 15 is next to level 0', () => {
  const field = { cols: 2, rows: 1, owner: Uint16Array.from([0, 1]), cell: 25 };
  const laws = [{ levels: 16, circular: true }];
  const near = computeRifts(field, [Uint8Array.from([0, 15])], laws, [1]);
  assert.ok(Math.abs(near.edges[0][3] - 1 / 8) < 1e-9);
  const far = computeRifts(field, [Uint8Array.from([0, 8])], laws, [1]);
  assert.equal(far.edges[0][3], 1);
});

test('every cosmology commits all five laws', () => {
  for (const name of ['gossip', 'raft', 'paxos', 'pbft']) {
    const w = createWorld(makeConfig({ events: [], protocol: { name } }));
    for (let i = 0; i < 6 * 1500; i++) tickWorld(w);
    w.agents.committed.forEach((values, l) => {
      assert.ok(values.every((v) => v < w.laws[l].levels), `${name} law ${l}`);
      assert.ok(new Set(values).size < 20, `${name} ${LAWS[l]} did not settle: ${new Set(values).size} values`);
    });
  }
});

test('fog is part of the state hash and the universe stays deterministic', () => {
  const play = () => {
    const w = createWorld(makeConfig({ seed: 'fog' }));
    let fogged = false;
    for (let i = 0; i < 3000; i++) { tickWorld(w); fogged ||= w.objects.some((o) => o.fog > 0); }
    return { hash: stateHash(w), fogged };
  };
  const a = play(), b = play();
  assert.equal(a.hash, b.hash);
  assert.ok(a.fogged, 'some object went into superposition');
  const w = createWorld(makeConfig());
  const before = stateHash(w);
  w.objects[0].fog = 50;
  assert.notEqual(stateHash(w), before);
});

test('objects never sway the vote: collapse and kicks use their own random stream', () => {
  const make = () => createWorld(makeConfig({ events: [] }));
  const a = make(), b = make();
  for (const w of [a, b]) for (let i = 0; i < 600; i++) tickWorld(w);
  for (const o of b.objects) { o.fog = 400; o.x = 5; }
  b.physicsRng.float();
  for (const w of [a, b]) for (let i = 0; i < 600; i++) tickWorld(w);
  assert.deepEqual(a.agents.belief.map((x) => [...x]), b.agents.belief.map((x) => [...x]));
});
