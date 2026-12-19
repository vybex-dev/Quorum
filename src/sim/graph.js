// Network topologies: who talks to whom. All start from each agent's nearest neighbours in space.
//   knn:         nothing else, a pure spatial lattice
//   small-world: a fraction `rewire` of the links go to random agents instead
//   clustered:   four spatial blocks; links stay inside a block, plus each agent has a chance `bridge` of one link out
//   islands:     four blocks with no links between them except `bridges` links joining neighbouring islands in a ring
// The default, small-world, draws exactly what it always has, so universes made before the other topologies existed are unchanged.
export function buildGraph(x, y, { topology = 'small-world', k, rewire, latency, bridge = 0.04, bridges = 3 }, rng) {
  const n = x.length;
  const links = Array.from({ length: n }, () => new Map()); // neighbour -> latency in protocol steps
  const connect = (i, j) => {
    if (i === j || links[i].has(j)) return false;
    const d = latency[0] + rng.int(latency[1] - latency[0] + 1);
    links[i].set(j, d);
    links[j].set(i, d);
    return true;
  };
  const blocked = topology === 'clustered' || topology === 'islands';
  const midX = (Math.min(...x) + Math.max(...x)) / 2, midY = (Math.min(...y) + Math.max(...y)) / 2;
  const block = Array.from(x, (_, i) => (x[i] < midX ? 0 : 1) + (y[i] < midY ? 0 : 2));
  const rewiring = topology === 'small-world' ? rewire : 0;
  for (let i = 0; i < n; i++) {
    const dist = (j) => (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2;
    const near = [...Array(n).keys()].filter((j) => j !== i && (!blocked || block[j] === block[i])).sort((a, b) => dist(a) - dist(b) || a - b);
    // k/2 nearest from each side gives a mean degree of about k.
    for (const j of near.slice(0, Math.ceil(k / 2) + 1)) {
      if (rng.float() < rewiring) connect(i, rng.int(n));
      else connect(i, j);
    }
  }
  const outside = (i) => { // a random agent in another block
    let j;
    do j = rng.int(n); while (block[j] === block[i]);
    return j;
  };
  if (topology === 'clustered') {
    for (let i = 0; i < n; i++) if (rng.float() < bridge) connect(i, outside(i));
  } else if (topology === 'islands') {
    const members = [0, 1, 2, 3].map((b) => [...Array(n).keys()].filter((i) => block[i] === b));
    for (let b = 0; b < 4; b++) {
      const from = members[b], to = members[(b + 1) % 4];
      for (let made = 0; made < bridges;) if (connect(from[rng.int(from.length)], to[rng.int(to.length)])) made++;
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
