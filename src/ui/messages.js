// What the page does with each message from the simulation worker.
//
//   'init'   a new universe is ready: static facts about it (positions, links, field, config, scenario)
//   'frame'  sent many times a second: the current state (beliefs, laws in force, balls, rifts, charts data...)
//   'inputs' the answer to withInputs() in engine.js
//   'csv'    the metrics file the player asked to download
//
// The worker is the only thing that knows the simulation; this file only copies what it sends into `state`
// and into the text on the page. Drawing the map is render.js's job.
import { $ } from './dom.js';
import { state } from './state.js';
import { LAWS } from '../sim/config.js';
import { LAW_NAMES } from './laws.js';
import { resolveInputs } from './engine.js';
import { showLegend, showScenario, showSession, showWhisper, showInspector, fillWhisperLevels } from './panels.js';

export function onWorkerMessage({ data }) {
  if (data.type === 'inputs') return resolveInputs(data.inputs);
  if (data.type === 'csv') return downloadCsv(data.text);
  if (data.type === 'init') return onInit(data);
  onFrame(data);
}

function onInit(scene) {
  state.cache = { rifts: null, move: null, samples: [] };
  state.scene = scene;
  showLegend();
  showScenario(scene.scenario);
  fillWhisperLevels(Number($('wLaw').value));
  if (scene.scenario) $('wLevel').value = scene.scenario.target.level;
}

function onFrame(frame) {
  if (!state.scene) return; // a leftover frame from the previous universe

  mergeCachedParts(frame);
  state.frame = frame;

  const stats = frame.stats[state.view.law];
  $('hash').textContent = frame.checkpoint ? `${frame.checkpoint.hash} at tick ${frame.checkpoint.tick}` : '–';
  $('tick').textContent = frame.tick;
  $('clock').textContent = Math.floor(frame.tick / 60);
  $('riftLength').textContent = frame.rifts.length;
  $('network').textContent = frame.cutX === null ? 'Network connected' : 'Network cut: the two halves vote separately';
  $('network').className = frame.cutX === null ? '' : 'state-cut';
  $('consensus').textContent = LAWS.map((id, l) => {
    const tick = frame.consensus[l];
    return `${LAW_NAMES[id]} ${tick === null ? 'not yet' : `${(tick / 60).toFixed(1)} s`}`;
  }).join(', ');
  $('stats').textContent = `${stats.distinct} different value${stats.distinct === 1 ? '' : 's'} in force; the most common is level ${stats.top} (${Math.round(stats.share * 100)}% of agents)`;

  showInspector(frame.inspected);
  showWhisper(frame);
  showSession(frame.session);
}

// Large worlds send their costly parts (rifts, moving positions, chart samples) only when they change.
// Remember the last copy and put it back into frames that leave it out.
function mergeCachedParts(frame) {
  const { cache } = state;
  if (frame.rifts) cache.rifts = frame.rifts;
  else frame.rifts = cache.rifts;

  if (frame.x) cache.move = { x: frame.x, y: frame.y, owner: frame.owner, observed: frame.observed };
  else if (cache.move) Object.assign(frame, cache.move);

  if (frame.samples) cache.samples = frame.samples;
  else frame.samples = cache.samples;
}

function downloadCsv(text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  link.download = `quorum-metrics-${state.scene.config.seed}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
