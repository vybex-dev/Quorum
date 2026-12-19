// "Share and save": copy a link to this exact universe, or keep it in this browser under a name.
// A universe is fully described by its config (stored as the difference from the defaults) plus the log of what
// the player did, so a link or a saved entry is just that, encoded as text (see src/sim/share.js).
import { $ } from './dom.js';
import { state } from './state.js';
import { send, withInputs } from './engine.js';
import { encodeShare, decodeShare, diffConfig } from '../sim/share.js';
import { startShared } from './universe.js';

const STORAGE_KEY = 'quorum:universes';

const payload = (inputs) => {
  const { scene } = state;
  return scene.scenario ? { s: scene.scenario.id, i: inputs } : { c: diffConfig(scene.config), i: inputs };
};
const linkFor = (data) => `${location.origin}${location.pathname}?${new URLSearchParams({ u: encodeShare(data) })}`;

function savedUniverses() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function writeSaved(all) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch { /* storage is full or switched off: nothing to do */ }
}

export function listSaved(chosen = '') {
  $('saved').replaceChildren(new Option('Saved universes', ''), ...Object.keys(savedUniverses()).map((name) => new Option(name, name)));
  $('saved').value = chosen;
}

export function initSharing() {
  $('shareCopy').onclick = () => withInputs(async (inputs) => {
    const link = linkFor(payload(inputs));
    $('shareText').value = link;
    $('shareText').select();
    try {
      await navigator.clipboard.writeText(link);
    } catch { /* clipboard not allowed: the link is in the box */ }
  });

  $('save').onclick = () => withInputs((inputs) => {
    const { scene } = state;
    const stamp = new Date().toISOString().slice(0, 16);
    const name = $('saveName').value.trim() || `${scene.scenario ? scene.scenario.title : scene.config.seed} ${stamp}`;
    writeSaved({ ...savedUniverses(), [name]: encodeShare(payload(inputs)) });
    listSaved(name);
  });

  $('load').onclick = () => {
    const found = decodeShare(savedUniverses()[$('saved').value]);
    if (found) startShared(found);
  };

  $('forget').onclick = () => {
    const all = savedUniverses();
    delete all[$('saved').value];
    writeSaved(all);
    listSaved();
  };

  $('metricsCsv').onclick = () => send({ type: 'csv' });
}
