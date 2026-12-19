// The knobs of a universe, and the definition of the five laws.
//
// A config is a plain object (defaultConfig below). makeConfig(overrides) copies it and replaces whole sections, so
// callers write only what differs: makeConfig({ seed: 'x', protocol: { name: 'raft' } }).
// The same config + the same seed always produces the same universe (see docs/CONCEPTS.md, "Determinism").
//
// A *law* has a number of discrete *levels* (for example 32 levels of friction). Agents believe and vote on levels;
// levelToValue turns a level into the real number the physics uses.

export const LAWS = ['gravity_strength', 'friction', 'gravity_angle', 'speed_limit', 'persistence'];
// Index of each law in the per-law arrays.
export const LAW = Object.fromEntries(LAWS.map((id, i) => [id, i]));

export const defaultConfig = {
  seed: 'quorum-0001',
  world: { width: 1600, height: 900, cell: 25 },
  agents: { count: 200, observerRatio: 0.1, sightRadius: 120, zealotRatio: 0.02, liarRatio: 0 },
  network: { topology: 'small-world', k: 6, rewire: 0.1, bridge: 0.04, bridges: 3, latency: [1, 3], drop: 0 }, // topology: knn, small-world, clustered or islands
  protocol: { name: 'gossip', rule: 'plurality', stepInterval: 6, sample: 3, mutation: 0.005, commitAfter: 5, splitBrain: false, proposeRate: 0.03 },
  laws: {
    gravity_strength: { levels: 32, min: 0, max: 2 },
    friction: { levels: 32, min: 0, max: 1 },
    gravity_angle: { levels: 16, min: 0, max: 337.5, circular: true, unit: 'deg' }, // level 0 pulls down, then clockwise
    speed_limit: { levels: 32, min: 50, max: 2000, unit: 'units/s' },
    persistence: { levels: 2, min: 0, max: 1, boolean: true }, // level 1 = unobserved objects keep existing
  },
  events: [
    { tick: 3000, type: 'partition', cut: { x: 800 } },
    { tick: 9000, type: 'heal' },
  ],
  objects: { count: 20 },
  rifts: { weights: [1, 1, 1, 1, 1] }, // one weight per law
};

export function makeConfig(overrides = {}) {
  const c = structuredClone(defaultConfig);
  for (const [key, value] of Object.entries(overrides)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(c[key], value);
    else c[key] = value;
  }
  return c;
}

export function levelToValue(law, level) {
  return law.min + (level / (law.levels - 1)) * (law.max - law.min);
}

// Human-readable value of a level, for the inspector.
export function describeLaw(law, level) {
  if (law.boolean) return level ? 'yes' : 'no';
  const v = levelToValue(law, level);
  return law.unit ? `${Math.round(v * 10) / 10} ${law.unit}` : v.toFixed(2);
}
