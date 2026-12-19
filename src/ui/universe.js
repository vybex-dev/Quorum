// Starting a universe: from the controls (restart), from a puzzle (playScenario) or from a share link (startShared).
// Each one clears the page's state, picks an engine and sends the worker an 'init' (or 'scenario') message.
import { $ } from './dom.js';
import { state, params } from './state.js';
import { engineFor, use, MOVING_SPEED } from './engine.js';
import { scenarios } from '../sim/scenarios.js';

const DEFAULT_SEED = 'quorum-0001';
const COSMOLOGIES = ['raft', 'paxos', 'pbft']; // anything else means Democracy (gossip)
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

// Put the URL's settings (?seed=, ?cosmology=, ?agents= ...) into the form when the page opens.
export function fillFormFromUrl() {
  $('seed').value = params.get('seed') || DEFAULT_SEED;
  $('rule').value = params.get('rule') === 'median' ? 'median' : 'plurality';
  $('cosmology').value = COSMOLOGIES.includes(params.get('cosmology')) ? params.get('cosmology') : 'gossip';
  $('splitBrain').checked = params.get('split') === '1';
  $('agents').value = clamp(Math.round(Number(params.get('agents'))) || 200, 10, 20000);
  $('moving').checked = params.get('moving') === '1';
  $('liars').value = clamp(Math.round(Number(params.get('liars')) || 0), 0, 60);
}

// The Rust engine only does Democracy, so the controls that need other cosmologies are switched off while it runs.
export function syncControls(engine) {
  const wasm = engine === 'wasm';
  const gossip = $('cosmology').value === 'gossip';
  $('cosmology').disabled = $('liars').disabled = $('scenario').disabled = wasm;
  $('rule').disabled = !(gossip || wasm);
  $('splitBrain').disabled = wasm || gossip;
  $('engine').textContent = wasm ? 'Engine: Rust / WebAssembly' : 'Engine: JavaScript';
}

// Free play: start a fresh universe from whatever the form says.
export function restart() {
  const seed = $('seed').value.trim() || DEFAULT_SEED;
  const rule = $('rule').value;
  const cosmology = $('cosmology').value;
  const splitBrain = $('splitBrain').checked;
  const liars = clamp(Math.round(Number($('liars').value) || 0), 0, 60);
  const count = clamp(Math.round(Number($('agents').value) || 200), 10, 20000);
  const speed = $('moving').checked ? MOVING_SPEED : 0;
  const agents = { count, ...(speed ? { speed } : {}) };
  const engine = engineFor(agents);

  // Keep the address bar in step with the form, so the URL alone recreates this starting universe.
  const record = { seed, rule, cosmology, split: splitBrain ? 1 : 0, liars, agents: count, moving: speed ? 1 : 0 };
  if (params.get('engine') === 'wasm') record.engine = 'wasm';
  history.replaceState(null, '', `?${new URLSearchParams(record)}`);

  state.scene = state.frame = null;
  state.view.size = $('size').checked;
  if (engine === 'wasm') {
    $('cosmology').value = 'gossip';
    $('liars').value = 0;
  }
  syncControls(engine);

  use(engine).postMessage({
    type: 'init',
    overrides: {
      seed,
      protocol: { rule, name: engine === 'wasm' ? 'gossip' : cosmology, splitBrain },
      agents: { ...agents, liarRatio: engine === 'wasm' ? 0 : liars / 100 },
    },
  });
}

// A puzzle. `inputs` replays recorded player actions (used by share links).
export function playScenario(id, inputs) {
  history.replaceState(null, '', `?${new URLSearchParams({ scenario: id })}`);
  state.scene = state.frame = null;
  syncControls('js');
  use('js').postMessage({ type: 'scenario', id, inputs });
}

// A decoded share link or saved universe: { c: config differences, s: puzzle id, i: recorded inputs }.
// The form is filled in too, so the controls match what is running.
export function startShared({ c = {}, s, i = [] }) {
  if (s && scenarios.some((sc) => sc.id === s)) return playScenario(s, i);

  const protocol = c.protocol ?? {};
  $('seed').value = c.seed ?? DEFAULT_SEED;
  $('cosmology').value = COSMOLOGIES.includes(protocol.name) ? protocol.name : 'gossip';
  $('rule').value = protocol.rule === 'median' ? 'median' : 'plurality';
  $('splitBrain').checked = !!protocol.splitBrain;
  $('liars').value = Math.round((c.agents?.liarRatio ?? 0) * 100);
  $('agents').value = c.agents?.count ?? 200;
  $('moving').checked = (c.agents?.speed ?? 0) > 0;

  state.scene = state.frame = null;
  const engine = engineFor(c.agents ?? {});
  syncControls(engine);
  use(engine).postMessage({ type: 'init', overrides: c, inputs: i });
}
