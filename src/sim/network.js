// Message passing for the quorum protocols (Raft, Paxos, PBFT). Gossip does not use it.
// A message travels the shortest path over links that are up, and arrives after the sum of the link delays.
// A cut or a heal changes which links are up, so the routes are recomputed (reroute). Messages in flight when a cut
// happens are lost.
// Note: routes() stores a distance for every pair of agents (n x n), which is why these protocols stop at 2,000 agents.
export function routes(graph) {
  const n = graph.length;
  const dist = new Int16Array(n * n).fill(-1);
  for (let from = 0; from < n; from++) {
    const buckets = [[from]];
    for (let d = 0; d < buckets.length; d++) {
      for (const i of buckets[d] || []) {
        if (dist[from * n + i] >= 0) continue;
        dist[from * n + i] = d;
        for (const { to, delay, up } of graph[i]) {
          if (up && dist[from * n + to] < 0) (buckets[d + delay] ||= []).push(to);
        }
      }
    }
  }
  return dist;
}

export function createMailbox(world) {
  const queue = new Map(); // protocol step -> messages due then
  const recent = Array.from({ length: world.graph.length }, () => []); // for the inspector only
  let dist = routes(world.graph);
  const span = dist.reduce((a, b) => Math.max(a, b), 1); // longest route while the network is whole
  const reachable = (a, b) => dist[a * world.graph.length + b] >= 0;
  return {
    span, queue, recent,
    reroute() { dist = routes(world.graph); },
    send(from, to, kind, body) {
      if (!reachable(from, to)) return;
      const { drop } = world.config.network;
      if (drop > 0 && world.rng.float() < drop) return;
      const at = world.step + Math.max(1, dist[from * world.graph.length + to]);
      if (!queue.has(at)) queue.set(at, []);
      queue.get(at).push({ from, to, kind, ...body });
    },
    deliver(handle) {
      const due = queue.get(world.step) || [];
      queue.delete(world.step);
      for (const m of due) {
        if (!reachable(m.from, m.to)) continue; // lost in a cut
        recent[m.to].push({ step: world.step, from: m.from, kind: m.kind });
        if (recent[m.to].length > 8) recent[m.to].shift();
        handle(m);
      }
    },
  };
}
