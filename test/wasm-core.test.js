import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from '../src/sim/config.js';
import { createWorld, tickWorld, replayInput } from '../src/sim/world.js';
import { stateHash } from '../src/sim/metrics.js';
import { loadCore, WasmWorld } from '../src/sim/wasm.js';
import { toParams } from '../src/sim/wasm-params.js';
import { encodeShare, decodeShare } from '../src/sim/share.js';

const core = await loadCore();
const gossip = (o = {}) => makeConfig({ ...o, protocol: { name: 'gossip', ...(o.protocol || {}) } });

test('the compiled WebAssembly core reproduces the JavaScript universe, hash for hash', () => {
  const config = gossip({ seed: 'quorum-0001' });
  const js = createWorld(config), wasm = new WasmWorld(core, config);
  // Objects match exactly until one collapses out of a fog (see docs/decisions.md, "Rust core"), which here happens after tick 7400.
  for (const t of [1, 6, 100, 1000, 3000, 3001, 5000]) {
    while (js.tick < t) tickWorld(js);
    wasm.advance(t - wasm.tick);
    assert.equal(wasm.hash(), stateHash(js), `tick ${t}`);
  }
});

test('with every cell watched the objects match JavaScript for the whole run, inputs included', () => {
  const config = gossip({ seed: 'watch', agents: { count: 600, observerRatio: 1 }, objects: { count: 40 } });
  const js = createWorld(config), wasm = new WasmWorld(core, config);
  const inputs = [{ tick: 100, type: 'kick' }, { tick: 500, type: 'whisper', agent: 7, law: 1, level: 3 }, { tick: 3500, type: 'partition', cut: { x: 500 } }];
  const a = [...inputs], b = [...inputs];
  for (let t = 0; t < 4000; t++) {
    while (a.length && a[0].tick <= js.tick) replayInput(js, a.shift());
    while (b.length && b[0].tick <= wasm.tick) wasm.replayInput(b.shift());
    tickWorld(js);
    wasm.advance(1);
  }
  assert.equal(wasm.hash(), stateHash(js));
  assert.deepEqual(wasm.inputs.map((i) => i.type), ['kick', 'whisper', 'partition']);
});

test('20,000 agents build, run, stay connected and keep their rifts', () => {
  const config = gossip({ agents: { count: 20000 }, world: { cell: 10 }, objects: { count: 100 } });
  const world = new WasmWorld(core, config);
  assert.equal(world.groupSizes().length, 1);
  const started = performance.now();
  world.advance(300);
  const msPerTick = (performance.now() - started) / 300;
  assert.ok(msPerTick < 16, `${msPerTick.toFixed(2)} ms per tick is too slow for 60 ticks per second`);
  assert.ok(world.flips > 0 && world.riftLength() > 0);
  world.cut(800);
  const sizes = world.groupSizes().sort((x, y) => y - x);
  assert.ok(sizes.length >= 2 && sizes[0] + sizes[1] > 19900, `a cut leaves two big halves (${sizes.slice(0, 4)}), maybe with a stray agent`);
});

test('moving agents are deterministic, and a cut with them in motion still splits the world', async () => {
  const run = async () => { const w = new WasmWorld(await loadCore(), gossip({ seed: 'mv', agents: { count: 500, speed: 40 }, events: [] })); w.advance(900); return w; };
  const a = await run(), b = await run();
  assert.equal(a.hash(), b.hash());
  const still = new WasmWorld(await loadCore(), gossip({ seed: 'mv', agents: { count: 500 }, events: [] }));
  still.advance(900);
  assert.notEqual(a.hash(), still.hash());
  assert.ok(a.x.every((v) => v >= 0 && v < 1600));
  a.cut(800);
  assert.equal(a.groupSizes().length, 2);
  const first = new WasmWorld(core, gossip()); // two worlds on one instance: the older handle is refused
  new WasmWorld(core, gossip());
  assert.throws(() => first.advance(1), /replaced/);
});

test('the core only runs gossip and refuses nonsense', () => {
  assert.throws(() => toParams(makeConfig({ protocol: { name: 'raft' } })), /only runs gossip/);
  assert.throws(() => new WasmWorld(core, gossip({ agents: { count: 0 } })), /refused/);
});

test('share links allow big and moving worlds, but not absurd ones', () => {
  const ok = decodeShare(encodeShare({ c: { agents: { count: 20000, speed: 40 } }, i: [] }));
  assert.equal(ok.c.agents.count, 20000);
  assert.equal(decodeShare(encodeShare({ c: { agents: { count: 20001 } } })), null);
  assert.equal(decodeShare(encodeShare({ c: { agents: { speed: -1 } } })), null);
});
