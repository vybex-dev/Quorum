import { draw, colour } from './render.js';
import { levelToValue, LAWS } from '../sim/config.js';

const $ = (id) => document.getElementById(id);
const canvas = $('world'), ctx = canvas.getContext('2d');
const worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
const view = { law: 0, links: false, numbers: false };
const params = new URLSearchParams(location.search);
let scene, frame, paused = false, fps = 0, frames = 0, since = performance.now();

$('seed').value = params.get('seed') || 'quorum-0001';
$('rule').value = params.get('rule') === 'median' ? 'median' : 'plurality';
$('legend').style.background = `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map(colour)})`;

function restart() {
  const seed = $('seed').value.trim() || 'quorum-0001', rule = $('rule').value;
  history.replaceState(null, '', `?${new URLSearchParams({ seed, rule })}`);
  scene = frame = null;
  worker.postMessage({ type: 'init', seed, rule });
}

worker.onmessage = ({ data }) => {
  if (data.type === 'init') scene = data;
  else {
    frame = data;
    $('hash').textContent = data.checkpoint ? `${data.checkpoint.hash} at tick ${data.checkpoint.tick}` : '–';
    $('tick').textContent = data.tick;
    const s = data.stats[view.law];
    $('stats').textContent = `${s.distinct} distinct values, most common is level ${s.top} (${Math.round(s.share * 100)}% of agents)`;
  }
};

$('restart').onclick = restart;
$('rule').onchange = restart;
$('seed').onkeydown = (e) => { if (e.key === 'Enter') restart(); };
$('law').onchange = (e) => { view.law = Number(e.target.value); };
$('links').onchange = (e) => { view.links = e.target.checked; };
$('numbers').onchange = (e) => { view.numbers = e.target.checked; };
$('speed').onchange = (e) => worker.postMessage({ type: 'speed', speed: Number(e.target.value) });
$('pause').onclick = () => {
  paused = !paused;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  worker.postMessage({ type: 'pause', paused });
};
$('step').onclick = () => { if (paused) worker.postMessage({ type: 'step' }); };
$('kick').onclick = () => worker.postMessage({ type: 'kick' });

canvas.onpointermove = (e) => {
  if (!scene || !frame) return;
  const box = canvas.getBoundingClientRect();
  const px = ((e.clientX - box.left) / box.width) * canvas.width;
  const py = ((e.clientY - box.top) / box.height) * canvas.height;
  const { field, config } = scene;
  const c = Math.min(field.cols - 1, Math.floor(px / field.cell)), r = Math.min(field.rows - 1, Math.floor(py / field.cell));
  const a = field.owner[r * field.cols + c];
  $('hover').textContent = `Agent ${a}: ` + LAWS.map((id, l) =>
    `${id} belief ${frame.belief[l][a]}, law ${frame.committed[l][a]} (${levelToValue(config.laws[id], frame.committed[l][a]).toFixed(2)})`).join(' | ');
};

function render(now) {
  frames++;
  if (now - since >= 1000) { fps = Math.round((frames * 1000) / (now - since)); $('fps').textContent = fps; frames = 0; since = now; }
  if (scene && frame) draw(ctx, scene, frame, view);
  requestAnimationFrame(render);
}
restart();
requestAnimationFrame(render);
