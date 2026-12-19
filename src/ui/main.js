// Entry point of the page (loaded by index.html). It builds the controls, starts a universe and runs the draw loop.
//
// How the page is organised:
//   engine.js    talks to the simulation worker (the simulation never runs on the page itself)
//   messages.js  turns the worker's messages into page state and text
//   state.js     the one shared state object
//   panels.js    writes the inspector, puzzle panel, legend and whisper box
//   controls.js  buttons, keys and clicks      share.js  links and saved universes
//   universe.js  starting a universe           research.js  the research panel
//   render.js    draws the map                 charts.js  draws the small charts
import { $ } from './dom.js';
import { state, params } from './state.js';
import { scenarios } from '../sim/scenarios.js';
import { decodeShare } from '../sim/share.js';
import { LAWS } from '../sim/config.js';
import { draw } from './render.js';
import { createCharts, drawCharts } from './charts.js';
import { setMessageHandler } from './engine.js';
import { onWorkerMessage } from './messages.js';
import { buildLawTabs, paintLegendBar, showLegend } from './panels.js';
import { initControls } from './controls.js';
import { fillFormFromUrl, restart, playScenario, startShared } from './universe.js';
import { initSharing, listSaved } from './share.js';
import { initResearch } from './research.js';

const ctx = $('world').getContext('2d');
const charts = createCharts($('charts'));

// ---- Start-up ---------------------------------------------------------------------------------------------------------

setMessageHandler(onWorkerMessage);
fillFormFromUrl();
paintLegendBar();
buildLawTabs();
initControls();
initSharing();
rememberIntroPanel();
showLegend();
listSaved();
initResearch(params);
startFromUrl();
requestAnimationFrame(drawLoop);

// A shared link (?u=...) wins, then ?scenario=..., otherwise free play from the form.
function startFromUrl() {
  const shared = decodeShare(params.get('u'));
  const scenarioId = params.get('scenario');
  if (shared) startShared(shared);
  else if (scenarios.some((sc) => sc.id === scenarioId)) playScenario(scenarioId);
  else restart();
}

// The "How to read this" panel stays closed once the player has closed it.
function rememberIntroPanel() {
  try {
    if (localStorage.getItem('quorum:intro') === 'closed') $('intro').open = false;
  } catch { /* storage is off: the panel stays open */ }
  $('intro').addEventListener('toggle', () => {
    try {
      localStorage.setItem('quorum:intro', $('intro').open ? 'open' : 'closed');
    } catch { /* ignore */ }
  });
}

// ---- Draw loop --------------------------------------------------------------------------------------------------------
// Runs once per screen refresh. It only draws; the simulation advances in the worker.

let fps = 0;
let framesThisSecond = 0;
let secondStartedAt = performance.now();
let drawMs = 0; // smoothed time spent drawing one frame
let chartsDrawnAt = 0;

function drawLoop(now) {
  framesThisSecond++;
  if (now - secondStartedAt >= 1000) {
    fps = Math.round((framesThisSecond * 1000) / (now - secondStartedAt));
    $('fps').textContent = fps;
    $('fps').title = `drawing takes ${drawMs.toFixed(1)} ms per frame`;
    framesThisSecond = 0;
    secondStartedAt = now;
  }

  const { scene, frame, view } = state;
  if (scene && frame) {
    const t0 = performance.now();
    draw(ctx, scene, frame, view, now);
    drawMs = 0.9 * drawMs + 0.1 * (performance.now() - t0);

    if (now - chartsDrawnAt > 250) { // the charts change slowly: four redraws a second is plenty
      drawCharts(charts, frame.samples, view.law, scene.config.laws[LAWS[view.law]].levels);
      chartsDrawnAt = now;
    }
  }
  requestAnimationFrame(drawLoop);
}
