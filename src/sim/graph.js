// Spatial small-world: link each agent to its nearest neighbours, then rewire a few links.
export function buildGraph(x, y, { k, rewire, latency }, rng) {
  const n = x.length;
  const links = Array.from({ length: n }, () => new Map()); // neighbour -> latency in protocol steps
  const connect = (i, j) => {
    if (i === j || links[i].has(j)) return false;
    const d = latency[0] + rng.int(latency[1] - latency[0] + 1);
    links[i].set(j, d);
    links[j].set(i, d);
    return true;
  };
  for (let i = 0; i < n; i++) {
    const dist = (j) => (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2;
    const near = [...Array(n).keys()].filter((j) => j !== i).sort((a, b) => dist(a) - dist(b) || a - b);
    // k/2 nearest from each side gives a mean degree of about k.
    for (const j of near.slice(0, Math.ceil(k / 2) + 1)) {
      if (rng.float() < rewire) connect(i, rng.int(n));
      else connect(i, j);
    }
  }
  return links.map((m) => [...m].map(([to, delay]) => ({ to, delay })));
}
