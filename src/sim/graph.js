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
  return links.map((m) => [...m].map(([to, delay]) => ({ to, delay, up: true })));
}

// Link state. A cut takes down every link that crosses the vertical line at cutX.
export function cutLinks(graph, x, cutX) {
  graph.forEach((links, i) => {
    for (const link of links) {
      if ((x[i] < cutX) !== (x[link.to] < cutX)) link.up = false;
    }
  });
}

export function healLinks(graph) {
  for (const links of graph) for (const link of links) link.up = true;
}

// Connected components over links that are up.
export function findGroups(graph) {
  const group = new Int32Array(graph.length).fill(-1);
  const sizes = [];
  for (let start = 0; start < graph.length; start++) {
    if (group[start] >= 0) continue;
    const members = [start];
    group[start] = sizes.length;
    for (const i of members) {
      for (const { to, up } of graph[i]) {
        if (up && group[to] < 0) { group[to] = sizes.length; members.push(to); }
      }
    }
    sizes.push(members.length);
  }
  return { group, sizes };
}
