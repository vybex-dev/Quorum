// Wires every button, drop-down, checkbox, key and canvas click on the page to the worker or to the view settings.
// (Share/save buttons live in share.js, the research panel in research.js.)
import { $ } from './dom.js';
import { state } from './state.js';
import { LAWS } from '../sim/config.js';
import { scenarios } from '../sim/scenarios.js';
import { LAW_NAMES } from './laws.js';
import { send } from './engine.js';
import { restart, playScenario } from './universe.js';
import { showLegend, fillWhisperLevels } from './panels.js';

export function initControls() {
  initUniverseControls();
  initMapControls();
  initPlaybackControls();
  initArchitectActions();
  initWhisper();
  initMapClicks();
}

// Changing any "Shape the universe" setting starts a new universe.
function initUniverseControls() {
  $('restart').onclick = () => restart();
  $('rule').onchange = () => restart();
  $('cosmology').onchange = () => restart();
  $('splitBrain').onchange = () => restart();
  $('liars').onchange = () => restart();
  $('seed').onkeydown = (e) => {
    if (e.key === 'Enter') restart();
  };
  $('scenario').onchange = (e) => (e.target.value ? playScenario(e.target.value) : restart());
  $('retry').onclick = () => playScenario(state.scene.scenario.id);

  scenarios.forEach((sc) => $('scenario').append(new Option(sc.title, sc.id)));
}

// What the map shows: which law, and the optional layers.
function initMapControls() {
  const { view } = state;
  $('law').onchange = (e) => {
    view.law = Number(e.target.value);
    showLegend();
  };
  $('size').onchange = (e) => { view.size = e.target.checked; };
  $('sight').onchange = (e) => { view.sight = e.target.checked; };
  $('links').onchange = (e) => { view.links = e.target.checked; };
  $('rifts').onchange = (e) => { view.rifts = e.target.checked; };
  $('numbers').onchange = (e) => { view.numbers = e.target.checked; };
}

// Pause, single-stepping, speed and the keyboard shortcuts.
function initPlaybackControls() {
  const setPaused = (paused) => {
    state.paused = paused;
    $('pause').textContent = paused ? 'Play' : 'Pause';
    send({ type: 'pause', paused });
    $('step').disabled = $('vote').disabled = !paused;
  };

  $('pause').onclick = () => setPaused(!state.paused);
  $('step').onclick = () => { if (state.paused) send({ type: 'step' }); };
  $('vote').onclick = () => send({ type: 'vote' });
  $('speed').onchange = (e) => send({ type: 'speed', speed: Number(e.target.value) });

  document.onkeydown = (e) => {
    if (['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) return;
    if (e.key === ' ') {
      e.preventDefault();
      setPaused(!state.paused);
    } else if (state.paused && e.key === '.') send({ type: 'step' });
    else if (state.paused && e.key === 'v') send({ type: 'vote' });
    else if (e.key === 'Escape') send({ type: 'select', agent: null });
  };
}

// The buttons under "Try this": things you can do to the universe from outside.
function initArchitectActions() {
  $('cut').onclick = () => send({ type: 'cut' });
  $('heal').onclick = () => send({ type: 'heal' });
  $('kick').onclick = () => send({ type: 'kick' });
}

// The whisper box in the inspector.
function initWhisper() {
  LAWS.forEach((id, l) => $('wLaw').append(new Option(LAW_NAMES[id], l)));
  $('wLaw').onchange = (e) => fillWhisperLevels(Number(e.target.value));
  $('wGo').onclick = () => {
    const { frame } = state;
    if (frame && frame.inspected) {
      send({ type: 'whisper', agent: frame.inspected.id, law: Number($('wLaw').value), level: Number($('wLevel').value) });
    }
  };
  $('close').onclick = () => send({ type: 'select', agent: null });
}

// Clicking the map selects the agent that rules that spot (the nearest one).
function initMapClicks() {
  $('world').onclick = (e) => {
    if (state.scene) send({ type: 'select', agent: agentUnder(e) });
  };
}

function agentUnder(e) {
  const canvas = $('world');
  const box = canvas.getBoundingClientRect();
  const px = ((e.clientX - box.left) / box.width) * canvas.width;
  const py = ((e.clientY - box.top) / box.height) * canvas.height;
  const field = state.scene.field;
  const owner = state.frame?.owner ?? field.owner;
  const col = Math.min(field.cols - 1, Math.max(0, Math.floor(px / field.cell)));
  const row = Math.min(field.rows - 1, Math.max(0, Math.floor(py / field.cell)));
  return owner[row * field.cols + col];
}
