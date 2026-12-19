// Everything that turns simulation data into words and widgets on the page: the law tabs and colour legend,
// the puzzle panel, the whisper box and the agent inspector. These functions only write to the DOM;
// the map itself is drawn by render.js.
import { $ } from './dom.js';
import { state } from './state.js';
import { LAWS, describeLaw } from '../sim/config.js';
import { LAW_NAMES, LAW_HELP } from './laws.js';
import { colour } from './render.js';

// ---- Law tabs and the colour legend under the map ---------------------------------------------------------------------

const lawTabs = [];

export function buildLawTabs() {
  LAWS.forEach((id, l) => {
    const tab = document.createElement('button');
    tab.className = 'tab';
    tab.role = 'tab';
    tab.textContent = LAW_NAMES[id];
    tab.onclick = () => {
      $('law').value = l;
      $('law').dispatchEvent(new Event('change')); // controls.js reacts to the <select>
    };
    $('lawTabs').append(tab);
    lawTabs.push(tab);
  });
}

// The gradient bar under the map: level 0 on the left to the top level on the right.
export function paintLegendBar() {
  const stops = [0, 0.25, 0.5, 0.75, 1].map(colour);
  $('legend').style.background = `linear-gradient(to right, ${stops})`;
}

// Refresh everything that depends on which law the map is showing.
export function showLegend() {
  const { scene, view } = state;
  const id = LAWS[view.law];
  const law = scene ? scene.config.laws[id] : null;
  const levels = law ? law.levels : 32;

  $('levelMin').textContent = law ? `0 (${describeLaw(law, 0)})` : 0;
  $('levelMax').textContent = law ? `${levels - 1} (${describeLaw(law, levels - 1)})` : levels - 1;
  $('legendNote').textContent = law && law.circular ? 'Directions wrap around: the last level sits next to the first.' : '';
  lawTabs.forEach((tab, l) => tab.setAttribute('aria-selected', String(l === view.law)));
  $('law').value = view.law;
  $('lawHelp').innerHTML = `<b>${LAW_NAMES[id]}.</b> ${LAW_HELP[id]} The map colours each region by the value it has voted for.`;
}

// ---- Whisper ---------------------------------------------------------------------------------------------------------

// Fill the "level" drop-down of the whisper box for law number `l` ("12: 1.2 units/s", ...).
export function fillWhisperLevels(l, chosen = 0) {
  const { scene } = state;
  const law = scene ? scene.config.laws[LAWS[l]] : null;
  const count = law ? law.levels : 32;
  const options = Array.from({ length: count }, (_, level) => new Option(law ? `${level}: ${describeLaw(law, level)}` : level, level));
  $('wLevel').replaceChildren(...options);
  $('wLevel').value = chosen;
}

// The cooldown and the result of the last whisper.
export function showWhisper(frame) {
  const wait = Math.max(0, frame.whisper.readyAt - frame.tick);
  const last = frame.whisper.last;
  $('wGo').disabled = wait > 0;

  let note = wait > 0 ? `Cooling down, ${(wait / 60).toFixed(1)} s. ` : 'Ready. ';
  if (last && last.ok) {
    note += last.adopted
      ? `Agent ${last.agent} took it up.`
      : `Agent ${last.agent} resisted (persuadability ${last.persuadability.toFixed(2)}).`;
  }
  $('wState').textContent = note;
}

// ---- Puzzle (scenario) panel -----------------------------------------------------------------------------------------

// Called when a universe starts. `scenario` is null in free play.
export function showScenario(scenario) {
  const { view } = state;
  $('scenarioPanel').hidden = !scenario;
  $('retry').hidden = !scenario;
  $('scenario').value = scenario ? scenario.id : '';
  $('cut').disabled = !!scenario;
  $('heal').disabled = !!scenario && !scenario.allow.includes('heal');
  $('result').hidden = true;
  if (!scenario) return;

  $('puzzles').open = true;
  $('scTitle').textContent = scenario.title;
  $('scCosmology').textContent = `(${scenario.cosmology})`;
  $('scBrief').textContent = scenario.brief;
  $('scGoal').textContent = scenario.goal;
  $('scHint').textContent = scenario.hint;

  // Point the map and the whisper box at the law the puzzle is about.
  const target = LAWS.indexOf(scenario.target.law);
  view.law = target;
  view.size = true;
  $('size').checked = true;
  $('law').value = target;
  $('wLaw').value = target;
  showLegend();
}

// Progress bar, timer and result while a puzzle is running. `session` is null in free play.
export function showSession(session) {
  const { scene } = state;
  if (!session || !scene.scenario) return;

  const needed = Math.round(scene.scenario.goalShare * 100);
  const holding = session.held ? `, holding ${(session.held * 3).toFixed(1)} of 3 s` : '';
  $('scProgress').value = session.share;
  $('scShare').textContent = `${Math.round(session.share * 100)}% of agents have it (need ${needed}%${holding})`;
  $('scTime').textContent = Math.ceil(session.left / 60);
  $('scWhispers').textContent = session.whispers;
  $('scCollateral').textContent = session.collateral;
  $('result').hidden = session.status === 'playing';

  if (session.status === 'won') {
    const r = session.result;
    $('result').textContent = `You won in ${r.seconds.toFixed(1)} s with ${r.whispers} whispers and ${r.collateral} collateral rift cells. Score ${r.score}. Press Retry to do better.`;
  } else if (session.status === 'lost') {
    $('result').textContent = 'Time is up: the goal was not reached. Press Retry to try again.';
  }
}

// ---- Agent inspector -------------------------------------------------------------------------------------------------

// `agent` is the worker's description of the clicked agent (see src/sim/inspect.js), or null when none is selected.
export function showInspector(agent) {
  $('inspector').hidden = !agent;
  if (!agent) return;

  const { scene } = state;
  const level = (l, n) => `${n} (${describeLaw(scene.config.laws[LAWS[l]], n)})`;
  const role = [agent.liar && 'LIAR', agent.zealot && 'zealot', agent.observer && 'observer'].filter(Boolean).join(', ') || 'ordinary';
  const gossip = scene.config.protocol.name === 'gossip';

  $('title').textContent = `Agent ${agent.id}`;
  $('traits').textContent = `${role}. Persuadability ${agent.persuadability.toFixed(2)}. Group of ${agent.groupSize} agents. ${agent.status}`;

  // Gossip agents show what their neighbours said; the other cosmologies show the messages they received.
  $('heardTable').hidden = !gossip;
  $('messageTable').hidden = gossip;
  $('messages').innerHTML = agent.messages.map((m) => `<tr><th>Agent ${m.from}</th><td>${m.kind}</td><td>${m.step}</td></tr>`).join('');

  $('beliefs').innerHTML = LAWS.map((id, l) => {
    const steady = gossip ? `${Math.min(agent.stable[l], agent.commitAfter)}/${agent.commitAfter}` : '–';
    return `<tr><th>${id}</th><td>${level(l, agent.belief[l])}</td><td>${level(l, agent.committed[l])}</td><td>${steady}</td></tr>`;
  }).join('');

  $('heardHead').innerHTML = `<tr><th>Neighbour (3 sampled per vote)</th><th>Delay (votes)</th>${LAWS.map((id) => `<th>${id}</th>`).join('')}</tr>`;
  $('heard').innerHTML = agent.heard.map((m) =>
    `<tr><th>Agent ${m.from}</th><td>${m.delay}</td>${LAWS.map((_, l) => `<td>${m.up ? m.values[l] : 'link cut'}</td>`).join('')}</tr>`).join('');
}
