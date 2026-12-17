// Share links (section 10.5): a universe is a small JSON object in the URL.
//   { c: config overrides, s: scenario id, i: input log }
// The config is stored as the difference from the defaults, so most links are short.
import { makeConfig } from './config.js';

const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function diffConfig(config, base = makeConfig()) {
  const out = {};
  for (const key of Object.keys(config)) {
    if (isPlain(config[key]) && isPlain(base[key])) {
      const inner = diffConfig(config[key], base[key]);
      if (Object.keys(inner).length) out[key] = inner;
    } else if (JSON.stringify(config[key]) !== JSON.stringify(base[key])) out[key] = config[key];
  }
  return out;
}

export function encodeShare(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

const TOP = ['seed', 'world', 'agents', 'network', 'protocol', 'laws', 'events', 'objects', 'rifts'];
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const INPUTS = {
  kick: () => true,
  heal: () => true,
  partition: (e) => isPlain(e.cut) && Number.isFinite(e.cut.x),
  whisper: (e) => isInt(e.agent, 0, 1e5) && isInt(e.law, 0, 20) && isInt(e.level, 0, 1000),
};

// Returns the payload, or null for anything that is not a share this program could have made.
export function decodeShare(text) {
  try {
    if (typeof text !== 'string' || text.length > 200000) return null;
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
    if (!isPlain(payload)) return null;
    const c = payload.c ?? {};
    if (!isPlain(c) || Object.keys(c).some((k) => !TOP.includes(k))) return null;
    if (c.seed !== undefined && (typeof c.seed !== 'string' || c.seed.length > 64)) return null;
    if (c.agents?.count !== undefined && !isInt(c.agents.count, 10, 20000)) return null;
    if (c.agents?.speed !== undefined && !(Number.isFinite(c.agents.speed) && c.agents.speed >= 0 && c.agents.speed <= 500)) return null;
    if (c.objects?.count !== undefined && !isInt(c.objects.count, 0, 500)) return null;
    if (payload.s !== undefined && typeof payload.s !== 'string') return null;
    const inputs = payload.i ?? [];
    if (!Array.isArray(inputs) || inputs.length > 5000) return null;
    for (const e of inputs) if (!isPlain(e) || !isInt(e.tick, 0, 1e8) || !INPUTS[e.type]?.(e)) return null;
    return { c, s: payload.s, i: inputs };
  } catch {
    return null;
  }
}
