export const LAWS = ['gravity_strength', 'friction'];

export const defaultConfig = {
  seed: 'quorum-0001',
  world: { width: 1600, height: 900, cell: 25 },
  agents: { count: 200, observerRatio: 0.1, zealotRatio: 0.02, liarRatio: 0 },
  network: { topology: 'small-world', k: 6, rewire: 0.1, latency: [1, 3], drop: 0 },
  protocol: { name: 'gossip', rule: 'plurality', stepInterval: 6, sample: 3, mutation: 0.005, commitAfter: 5, splitBrain: false, proposeRate: 0.03 },
  laws: {
    gravity_strength: { levels: 32, min: 0, max: 2 },
    friction: { levels: 32, min: 0, max: 1 },
  },
  events: [
    { tick: 3000, type: 'partition', cut: { x: 800 } },
    { tick: 9000, type: 'heal' },
  ],
  objects: { count: 20 },
  rifts: { weights: [1, 1] }, // one weight per law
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
