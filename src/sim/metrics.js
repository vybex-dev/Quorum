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
  feed(Float64Array.from(objects.flatMap((o) => [o.x, o.y, o.vx, o.vy])));
  feed(Uint32Array.from([world.tick, ...world.rng.state()]));
  return h.toString(16).padStart(8, '0');
}
