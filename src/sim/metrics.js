// Numbers measured from a world: per-law statistics, the state hash used to prove two runs are identical,
// spatial domains, and the row of live metrics behind the charts and the metrics CSV. Read-only: nothing here changes a world.

export function lawStats(values) {
  const counts = new Map();
  let sum = 0;
  for (const v of values) { counts.set(v, (counts.get(v) || 0) + 1); sum += v; }
  let top = 0, share = 0, entropy = 0;
  for (const [v, c] of counts) {
    const p = c / values.length;
    entropy -= p * Math.log2(p);
    if (p > share) { share = p; top = v; }
  }
  return { mean: sum / values.length, top, share, distinct: counts.size, entropy };
}

// FNV-1a over the full mutable state.
export function stateHash(world) {
  let h = 0x811c9dc5;
  const feed = (typed) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  };
  const { agents, objects, history } = world;
  [...agents.belief, ...agents.committed, ...agents.stable, ...history.flat()].forEach(feed);
  feed(Float64Array.from(objects.flatMap((o) => [o.x, o.y, o.vx, o.vy, o.fog])));
  feed(Uint32Array.from([world.tick, world.whisperReadyAt, ...world.rng.state(), ...world.physicsRng.state()]));
  feed(Int32Array.from(world.protocol.state()));
  return h.toString(16).padStart(8, '0');
}

// Spatial domains: connected patches of cells with the same committed value.
export function countDomains({ cols, rows, owner }, committed) {
  const seen = new Uint8Array(cols * rows);
  let domains = 0;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start]) continue;
    domains++;
    seen[start] = 1;
    const value = committed[owner[start]];
    const stack = [start];
    while (stack.length) {
      const i = stack.pop(), c = i % cols;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (j >= 0 && j < seen.length && !seen[j] && committed[owner[j]] === value) { seen[j] = 1; stack.push(j); }
      }
    }
  }
  return domains;
}

// One row of the live metrics (charts and CSV). flipsBefore / votes give the flip rate since the last sample.
export function sample(world, riftLength, previous) {
  const { agents, field, groups, config } = world;
  const n = agents.x.length, middle = config.world.width / 2;
  const votes = previous ? world.step - previous.step : world.step;
  const flips = world.flips - (previous ? previous.flips : 0);
  const sideMean = (values, west) => {
    let sum = 0, count = 0;
    for (let i = 0; i < n; i++) if ((agents.x[i] < middle) === west) { sum += values[i]; count++; }
    return count ? sum / count : 0;
  };
  return {
    tick: world.tick, step: world.step, flips: world.flips,
    flipRate: votes ? flips / (votes * n * agents.committed.length) : 0,
    riftLength,
    groups: groups.sizes.length,
    largestGroup: Math.max(...groups.sizes),
    availability: [...Array(n).keys()].filter((i) => world.protocol.canCommit(world, i)).length / n,
    laws: agents.committed.map((values, l) => {
      const { distinct } = lawStats(values);
      return {
        distinct,
        entropy: lawStats(agents.belief[l]).entropy,
        domains: countDomains(field, values),
        west: sideMean(values, true),
        east: sideMean(values, false),
      };
    }),
  };
}
