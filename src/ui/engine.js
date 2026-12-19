// Talking to the simulation. The page never runs the simulation itself: a Web Worker does, and the page
// exchanges messages with it. There are two workers that speak exactly the same messages:
//   'js'   src/workers/sim-js.worker.js    every cosmology, scenarios, up to 2,000 agents
//   'wasm' src/workers/sim-wasm.worker.js  the Rust core: Democracy (gossip) only, up to 20,000 agents, moving agents
// This module creates them on demand, keeps exactly one of them running and forwards messages to it.
import { $ } from './dom.js';
import { state, params } from './state.js';

export const MOVING_SPEED = 40; // units per second, used when "Moving agents" is ticked
const MAX_JS_AGENTS = 2000;

const WORKER_URLS = {
  js: new URL('../workers/sim-js.worker.js', import.meta.url),
  wasm: new URL('../workers/sim-wasm.worker.js', import.meta.url),
};

const workers = {}; // name -> Worker, created the first time it is needed
let active = null; // the worker whose messages the page listens to
let onMessage = () => {}; // set once by main.js (see messages.js)

export function setMessageHandler(handler) {
  onMessage = handler;
}

// Which engine a universe needs: Rust above 2,000 agents or with moving agents (or when forced with ?engine=wasm).
export function engineFor(agents) {
  const tooBigForJs = (agents.count ?? 200) > MAX_JS_AGENTS;
  const moving = (agents.speed ?? 0) > 0;
  return params.get('engine') === 'wasm' || tooBigForJs || moving ? 'wasm' : 'js';
}

// Make `name` the running engine and bring it up to date with the page's pause and speed settings.
export function use(name) {
  workers[name] ??= createWorker(name);
  for (const [other, worker] of Object.entries(workers)) {
    if (other !== name) worker.postMessage({ type: 'pause', paused: true });
  }
  active = workers[name];
  active.postMessage({ type: 'pause', paused: state.paused });
  active.postMessage({ type: 'speed', speed: Number($('speed').value) });
  return active;
}

function createWorker(name) {
  const worker = new Worker(WORKER_URLS[name], { type: 'module' });
  // Ignore anything a worker says after another one has taken over.
  worker.onmessage = (event) => {
    if (workers[name] === active) onMessage(event);
  };
  return worker;
}

export const send = (message) => active.postMessage(message);

// Asking the worker for the input log (whispers, cuts, kicks...) is asynchronous: the answer arrives later as an
// 'inputs' message. withInputs remembers what to do with it; messages.js calls resolveInputs when it arrives.
let waitingForInputs = null;

export function withInputs(then) {
  waitingForInputs = then;
  send({ type: 'inputs' });
}

export function resolveInputs(inputs) {
  waitingForInputs?.(inputs);
  waitingForInputs = null;
}
