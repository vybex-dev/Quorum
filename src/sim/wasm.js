// Loads the Rust core (core/, built to src/sim/quorum_core.wasm) and wraps it so the rest of the program can treat it like a
// world. Gossip only; the quorum protocols stay in JavaScript. See core/README.md.
import { toParams } from './wasm-params.js';

export const WASM_URL = new URL('./quorum_core.wasm', import.meta.url);
export const LAW_COUNT = 5;

// Accepts bytes, or a URL to fetch (a browser) or read (Node).
export async function loadCore(source = WASM_URL) {
  let bytes = source;
  if (source instanceof URL || typeof source === 'string') {
    if (typeof process !== 'undefined' && process.versions?.node && (source.protocol ?? 'file:') === 'file:') {
      bytes = await (await import('node:fs/promises')).readFile(source);
    } else {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`could not load ${source}: ${response.status}`);
      bytes = await response.arrayBuffer();
    }
  }
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return instance.exports;
}

// A WebAssembly instance holds one world. Making another on the same instance replaces the first, so the old handle is
// refused from then on rather than quietly reading the new world. Load the core again for two worlds at once.
const current = new WeakMap();

export class WasmWorld {
  constructor(core, config) {
    this.core = core;
    this.config = config;
    this.inputs = []; // log of player inputs, like world.inputs in the JavaScript world
    const flat = toParams(config);
    const seed = new TextEncoder().encode(config.seed);
    const pf = core.q_alloc(flat.byteLength), ps = core.q_alloc(seed.length);
    new Float64Array(core.memory.buffer, pf, flat.length).set(flat);
    new Uint8Array(core.memory.buffer, ps, seed.length).set(seed);
    const status = core.q_create(pf, flat.length, ps, seed.length);
    core.q_free(pf, flat.byteLength);
    core.q_free(ps, seed.length);
    if (status !== 0) throw new Error('the core refused these parameters');
    current.set(core, this);
    this.n = core.q_agent_count();
    this.laws = Object.values(config.laws);
    this.edgeList = null;
  }

  // Views are made fresh each time: memory may have grown, and the field is rebuilt when agents move.
  get memory() { this.alive(); return this.core.memory.buffer; }
  alive() { if (current.get(this.core) !== this) throw new Error('this world was replaced by a newer one on the same WebAssembly instance'); }
  f64(ptr, length) { return new Float64Array(this.memory, ptr, length); }
  u8(ptr, length) { return new Uint8Array(this.memory, ptr, length); }
  get x() { return this.f64(this.core.q_x_ptr(), this.n); }
  get y() { return this.f64(this.core.q_y_ptr(), this.n); }
  belief(law) { return this.u8(this.core.q_belief_ptr(law), this.n); }
  committed(law) { return this.u8(this.core.q_committed_ptr(law), this.n); }
  stable(law) { return this.u8(this.core.q_stable_ptr(law), this.n); }
  get persuadability() { return this.f64(this.core.q_persuadability_ptr(), this.n); }
  get zealot() { return this.u8(this.core.q_zealot_ptr(), this.n); }
  get observer() { return this.u8(this.core.q_observer_ptr(), this.n); }
  get group() { return new Int32Array(this.memory, this.core.q_group_ptr(), this.n); }
  get field() {
    const c = this.core, cols = c.q_field_cols(), rows = c.q_field_rows();
    return { cols, rows, cell: this.config.world.cell, owner: new Uint32Array(this.memory, c.q_owner_ptr(), cols * rows), observed: this.u8(c.q_observed_ptr(), cols * rows) };
  }
  get objects() {
    const c = this.core, v = this.f64(c.q_objects_ptr(), c.q_object_count() * 7), out = [];
    for (let k = 0; k < v.length; k += 7) out.push({ x: v[k], y: v[k + 1], vx: v[k + 2], vy: v[k + 3], r: v[k + 4], fog: v[k + 6] });
    return out;
  }
  // Neighbour lists in CSR form, as live views.
  get graph() {
    const c = this.core;
    return { off: new Uint32Array(this.memory, c.q_graph_off_ptr(), this.n + 1), delay: this.u8(c.q_graph_delay_ptr(), c.q_graph_len()), to: new Uint32Array(this.memory, c.q_graph_to_ptr(), c.q_graph_len()), up: this.u8(c.q_graph_up_ptr(), c.q_graph_len()) };
  }
  // Each link once, as [a, b]; with `down`, only the cut ones.
  edges(down = false) {
    const { off, to, up } = this.graph, out = [];
    for (let i = 0; i < this.n; i++) for (let e = off[i]; e < off[i + 1]; e++) if (to[e] > i && (up[e] === 0) === down) out.push([i, to[e]]);
    return out;
  }

  get tick() { return this.core.q_tick_count(); }
  get step() { return this.core.q_step_count(); }
  get flips() { return this.core.q_flips(); }
  get cutX() { const x = this.core.q_cut_x(); return x < 0 ? null : x; }
  get whisperReadyAt() { return this.core.q_whisper_ready_at(); }
  get moving() { return (this.config.agents.speed ?? 0) > 0; }
  advance(count = 1) { this.alive(); this.core.q_tick(count); }
  hash() { this.alive(); return (this.core.q_state_hash() >>> 0).toString(16).padStart(8, '0'); }
  discreteHash() { this.alive(); return (this.core.q_discrete_hash() >>> 0).toString(16).padStart(8, '0'); }
  riftLength() { this.alive(); return this.core.q_rift_length(); }
  groupSizes() {
    const sizes = new Array(this.core.q_group_count()).fill(0);
    for (const g of this.group) sizes[g]++;
    return sizes;
  }

  kick() { this.alive(); this.inputs.push({ tick: this.tick, type: 'kick' }); this.core.q_kick(); }
  cut(x = this.config.world.width / 2) { this.alive(); this.inputs.push({ tick: this.tick, type: 'partition', cut: { x } }); this.core.q_cut(x); }
  heal() { this.alive(); this.inputs.push({ tick: this.tick, type: 'heal' }); this.core.q_heal(); }
  // { ok, adopted, reason } like whisper() in world.js.
  whisper(agent, law, level) {
    this.alive();
    const tick = this.tick, code = this.core.q_whisper(agent, law, level);
    if (code === 0) return { ok: false, reason: 'invalid' };
    if (code === 1) return { ok: false, reason: 'cooldown', wait: this.whisperReadyAt - tick };
    this.inputs.push({ tick, type: 'whisper', agent, law, level });
    return { ok: true, adopted: code === 3 };
  }
  replayInput(input) {
    if (input.type === 'kick') this.kick();
    else if (input.type === 'whisper') this.whisper(input.agent, input.law, input.level);
    else if (input.type === 'partition') this.cut(input.cut.x);
    else if (input.type === 'heal') this.heal();
  }
}
