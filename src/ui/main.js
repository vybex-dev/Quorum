import { draw, colour } from './render.js';
import { createCharts, drawCharts } from './charts.js';
import { describeLaw, LAWS, LAW } from '../sim/config.js';
import { scenarios } from '../sim/scenarios.js';
import { encodeShare, decodeShare, diffConfig } from '../sim/share.js';
import { initResearch } from './research.js';

const $ = (id) => document.getElementById(id);
const canvas = $('world'), ctx = canvas.getContext('2d');
const worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
const view = { law: 0, links: false, numbers: false, rifts: true, sight: false, size: false };
const params = new URLSearchParams(location.search);
const charts = createCharts($('charts'));
let chartsAt = 0;
let scene, frame, paused = false, fps = 0, frames = 0, since = performance.now();

$('seed').value = params.get('seed') || 'quorum-0001';
$('rule').value = params.get('rule') === 'median' ? 'median' : 'plurality';
$('cosmology').value = ['raft', 'paxos', 'pbft'].includes(params.get('cosmology')) ? params.get('cosmology') : 'gossip';
$('splitBrain').checked = params.get('split') === '1';
$('liars').value = Math.min(60, Math.max(0, Math.round(Number(params.get('liars')) || 0)));
$('legend').style.background = `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map(colour)})`;

const LAW_NAMES = { gravity_strength: 'Gravity strength', friction: 'Friction', gravity_angle: 'Gravity direction', speed_limit: 'Speed limit', persistence: 'Persistence' };
scenarios.forEach((sc) => $('scenario').append(new Option(sc.title, sc.id)));
LAWS.forEach((id, l) => $('wLaw').append(new Option(LAW_NAMES[id], l)));
function fillLevels(l, chosen = 0) {
  const law = scene ? scene.config.laws[LAWS[l]] : null;
  $('wLevel').replaceChildren(...Array.from({ length: law ? law.levels : 32 }, (_, level) =>
    new Option(law ? `${level}: ${describeLaw(law, level)}` : level, level)));
  $('wLevel').value = chosen;
}

function restart() {
  const seed = $('seed').value.trim() || 'quorum-0001', rule = $('rule').value;
  const name = $('cosmology').value, splitBrain = $('splitBrain').checked;
  const liars = Math.min(60, Math.max(0, Math.round(Number($('liars').value) || 0)));
  history.replaceState(null, '', `?${new URLSearchParams({ seed, rule, cosmology: name, split: splitBrain ? 1 : 0, liars })}`);
  $('rule').disabled = name !== 'gossip';
  $('splitBrain').disabled = name === 'gossip';
  scene = frame = null;
  view.size = $('size').checked;
  worker.postMessage({ type: 'init', overrides: { seed, protocol: { rule, name, splitBrain }, agents: { liarRatio: liars / 100 } } });
}

worker.onmessage = ({ data }) => {
  if (data.type === 'inputs') { waiting?.(data.inputs); waiting = null; return; }
  if (data.type === 'csv') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data.text], { type: 'text/csv' }));
    a.download = `quorum-metrics-${scene.config.seed}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    return;
  }
  if (data.type === 'init') { scene = data; showLegend(); showScenario(data.scenario); fillLevels(Number($('wLaw').value)); if (data.scenario) $('wLevel').value = data.scenario.target.level; }
  else if (scene) { // drop frames left over from the previous universe
    frame = data;
    $('hash').textContent = data.checkpoint ? `${data.checkpoint.hash} at tick ${data.checkpoint.tick}` : '–';
    $('tick').textContent = data.tick;
    const s = data.stats[view.law];
    $('riftLength').textContent = data.rifts.length;
    showInspector(data.inspected);
    showWhisper(data);
    showSession(data.session);
    $('network').textContent = data.cutX === null ? 'Network whole' : 'Network CUT';
    $('consensus').textContent = LAWS.map((id, l) => `${id}: ${data.consensus[l] === null ? 'not reached' : `tick ${data.consensus[l]}`}`).join(', ');
    $('stats').textContent = `${s.distinct} distinct values, most common is level ${s.top} (${Math.round(s.share * 100)}% of agents)`;
  }
};

$('restart').onclick = () => restart();
$('rule').onchange = () => restart();
$('cosmology').onchange = () => restart();
$('splitBrain').onchange = () => restart();
$('liars').onchange = () => restart();
$('seed').onkeydown = (e) => { if (e.key === 'Enter') restart(); };
$('scenario').onchange = (e) => (e.target.value ? playScenario(e.target.value) : restart());
function showLegend() {
  const levels = scene ? scene.config.laws[LAWS[view.law]].levels : 32;
  $('levelMax').textContent = levels - 1;
}
$('law').onchange = (e) => { view.law = Number(e.target.value); showLegend(); };
$('wLaw').onchange = (e) => fillLevels(Number(e.target.value));
$('wGo').onclick = () => {
  if (frame && frame.inspected) worker.postMessage({ type: 'whisper', agent: frame.inspected.id, law: Number($('wLaw').value), level: Number($('wLevel').value) });
};
$('size').onchange = (e) => { view.size = e.target.checked; };
$('retry').onclick = () => playScenario(scene.scenario.id);
$('sight').onchange = (e) => { view.sight = e.target.checked; };
$('links').onchange = (e) => { view.links = e.target.checked; };
$('rifts').onchange = (e) => { view.rifts = e.target.checked; };
$('numbers').onchange = (e) => { view.numbers = e.target.checked; };
$('speed').onchange = (e) => worker.postMessage({ type: 'speed', speed: Number(e.target.value) });
function setPaused(value) {
  paused = value;
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  worker.postMessage({ type: 'pause', paused });
  $('step').disabled = $('vote').disabled = !paused;
}
$('pause').onclick = () => setPaused(!paused);
$('vote').onclick = () => worker.postMessage({ type: 'vote' });
document.onkeydown = (e) => {
  if (['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) return;
  if (e.key === ' ') { e.preventDefault(); setPaused(!paused); }
  else if (paused && e.key === '.') worker.postMessage({ type: 'step' });
  else if (paused && e.key === 'v') worker.postMessage({ type: 'vote' });
  else if (e.key === 'Escape') worker.postMessage({ type: 'select', agent: null });
};
$('step').onclick = () => { if (paused) worker.postMessage({ type: 'step' }); };
$('cut').onclick = () => worker.postMessage({ type: 'cut' });
$('heal').onclick = () => worker.postMessage({ type: 'heal' });
$('kick').onclick = () => worker.postMessage({ type: 'kick' });

// The nearest agent to the pointer: the one whose law applies there.
function agentUnder(e) {
  const box = canvas.getBoundingClientRect();
  const px = ((e.clientX - box.left) / box.width) * canvas.width;
  const py = ((e.clientY - box.top) / box.height) * canvas.height;
  const { field } = scene;
  const c = Math.min(field.cols - 1, Math.max(0, Math.floor(px / field.cell)));
  const r = Math.min(field.rows - 1, Math.max(0, Math.floor(py / field.cell)));
  return field.owner[r * field.cols + c];
}
canvas.onclick = (e) => { if (scene) worker.postMessage({ type: 'select', agent: agentUnder(e) }); };
$('close').onclick = () => worker.postMessage({ type: 'select', agent: null });

function playScenario(id, inputs) {
  history.replaceState(null, '', `?${new URLSearchParams({ scenario: id })}`);
  scene = frame = null;
  worker.postMessage({ type: 'scenario', id, inputs });
}

// Share links (section 10.5): the config as a difference from the defaults, plus everything the player did, so
// opening the link replays the same universe. Saved universes are the same text kept in localStorage.
let waiting = null;
const withInputs = (then) => { waiting = then; worker.postMessage({ type: 'inputs' }); };
const payload = (inputs) => (scene.scenario ? { s: scene.scenario.id, i: inputs } : { c: diffConfig(scene.config), i: inputs });
const linkFor = (p) => `${location.origin}${location.pathname}?${new URLSearchParams({ u: encodeShare(p) })}`;

function startShared({ c = {}, s, i = [] }) {
  if (s && scenarios.some((sc) => sc.id === s)) return playScenario(s, i);
  const protocol = c.protocol ?? {};
  $('seed').value = c.seed ?? 'quorum-0001';
  $('cosmology').value = ['raft', 'paxos', 'pbft'].includes(protocol.name) ? protocol.name : 'gossip';
  $('rule').value = protocol.rule === 'median' ? 'median' : 'plurality';
  $('splitBrain').checked = !!protocol.splitBrain;
  $('liars').value = Math.round((c.agents?.liarRatio ?? 0) * 100);
  $('rule').disabled = $('cosmology').value !== 'gossip';
  $('splitBrain').disabled = $('cosmology').value === 'gossip';
  scene = frame = null;
  worker.postMessage({ type: 'init', overrides: c, inputs: i });
}

const saved = () => { try { return JSON.parse(localStorage.getItem('quorum:universes')) || {}; } catch { return {}; } };
function listSaved(chosen = '') {
  $('saved').replaceChildren(new Option('Saved universes', ''), ...Object.keys(saved()).map((name) => new Option(name, name)));
  $('saved').value = chosen;
}
$('shareCopy').onclick = () => withInputs(async (inputs) => {
  const link = linkFor(payload(inputs));
  $('shareText').value = link;
  $('shareText').select();
  try { await navigator.clipboard.writeText(link); } catch { /* the link is in the box */ }
});
$('save').onclick = () => withInputs((inputs) => {
  const name = $('saveName').value.trim() || `${(scene.scenario ? scene.scenario.title : scene.config.seed)} ${new Date().toISOString().slice(0, 16)}`;
  try { localStorage.setItem('quorum:universes', JSON.stringify({ ...saved(), [name]: encodeShare(payload(inputs)) })); } catch { /* storage is full or off */ }
  listSaved(name);
});
$('load').onclick = () => {
  const found = decodeShare(saved()[$('saved').value]);
  if (found) startShared(found);
};
$('forget').onclick = () => {
  const all = saved();
  delete all[$('saved').value];
  try { localStorage.setItem('quorum:universes', JSON.stringify(all)); } catch { /* ignore */ }
  listSaved();
};
$('metricsCsv').onclick = () => worker.postMessage({ type: 'csv' });

function showScenario(sc) {
  $('scenarioPanel').hidden = !sc;
  $('retry').hidden = !sc;
  $('scenario').value = sc ? sc.id : '';
  $('cut').disabled = !!sc;
  $('heal').disabled = !!sc && !sc.allow.includes('heal');
  $('result').hidden = true;
  if (!sc) return;
  $('scTitle').textContent = sc.title;
  $('scCosmology').textContent = `(${sc.cosmology})`;
  $('scBrief').textContent = sc.brief;
  $('scGoal').textContent = sc.goal;
  $('scHint').textContent = sc.hint;
  view.law = LAW[sc.target.law];
  view.size = true;
  $('size').checked = true;
  $('law').value = view.law;
  $('wLaw').value = view.law;
  showLegend();
}

function showSession(s) {
  if (!s || !scene.scenario) return;
  const need = Math.round(scene.scenario.goalShare * 100);
  $('scProgress').value = s.share;
  $('scShare').textContent = `${Math.round(s.share * 100)}% of agents have it (need ${need}%${s.held ? `, holding ${(s.held * 3).toFixed(1)} of 3 s` : ''})`;
  $('scTime').textContent = Math.ceil(s.left / 60);
  $('scWhispers').textContent = s.whispers;
  $('scCollateral').textContent = s.collateral;
  $('result').hidden = s.status === 'playing';
  if (s.status === 'won') {
    $('result').textContent = `You won in ${s.result.seconds.toFixed(1)} s with ${s.result.whispers} whispers and ${s.result.collateral} collateral rift cells. Score ${s.result.score}. Press Retry to do better.`;
  } else if (s.status === 'lost') {
    $('result').textContent = 'Time is up: the goal was not reached. Press Retry to try again.';
  }
}

function showWhisper(f) {
  const wait = Math.max(0, f.whisper.readyAt - f.tick), last = f.whisper.last;
  $('wGo').disabled = wait > 0;
  let note = wait > 0 ? `Cooling down, ${(wait / 60).toFixed(1)} s. ` : 'Ready. ';
  if (last && last.ok) {
    note += last.adopted ? `Agent ${last.agent} took it up.` : `Agent ${last.agent} resisted (persuadability ${last.persuadability.toFixed(2)}).`;
  }
  $('wState').textContent = note;
}

function showInspector(a) {
  $('inspector').hidden = !a;
  if (!a) return;
  const value = (l, level) => `${level} (${describeLaw(scene.config.laws[LAWS[l]], level)})`;
  const role = [a.liar && 'LIAR', a.zealot && 'zealot', a.observer && 'observer'].filter(Boolean).join(', ') || 'ordinary';
  $('title').textContent = `Agent ${a.id}`;
  $('traits').textContent = `${role}. Persuadability ${a.persuadability.toFixed(2)}. Group of ${a.groupSize} agents. ${a.status}`;
  const gossip = scene.config.protocol.name === 'gossip';
  $('heardTable').hidden = !gossip;
  $('messageTable').hidden = gossip;
  $('messages').innerHTML = a.messages.map((m) => `<tr><th>Agent ${m.from}</th><td>${m.kind}</td><td>${m.step}</td></tr>`).join('');
  $('beliefs').innerHTML = LAWS.map((id, l) =>
    `<tr><th>${id}</th><td>${value(l, a.belief[l])}</td><td>${value(l, a.committed[l])}</td><td>${gossip ? `${Math.min(a.stable[l], a.commitAfter)}/${a.commitAfter}` : '–'}</td></tr>`).join('');
  $('heardHead').innerHTML = `<tr><th>Neighbour (3 sampled per vote)</th><th>Delay (votes)</th>${LAWS.map((id) => `<th>${id}</th>`).join('')}</tr>`;
  $('heard').innerHTML = a.heard.map((m) =>
    `<tr><th>Agent ${m.from}</th><td>${m.delay}</td>${LAWS.map((_, l) => `<td>${m.up ? m.values[l] : 'link cut'}</td>`).join('')}</tr>`).join('');
}

function render(now) {
  frames++;
  if (now - since >= 1000) { fps = Math.round((frames * 1000) / (now - since)); $('fps').textContent = fps; frames = 0; since = now; }
  if (scene && frame) { draw(ctx, scene, frame, view, now); if (now - chartsAt > 250) { drawCharts(charts, frame.samples, view.law, scene.config.laws[LAWS[view.law]].levels); chartsAt = now; } }
  requestAnimationFrame(render);
}
const wanted = params.get('scenario'), shared = decodeShare(params.get('u'));
listSaved();
initResearch(params);
if (shared) startShared(shared);
else if (scenarios.some((sc) => sc.id === wanted)) playScenario(wanted);
else restart();
requestAnimationFrame(render);
