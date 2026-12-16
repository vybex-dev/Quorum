// Read-only view of one agent for the inspector.
export function groupOf(graph, start) {
  const seen = new Set([start]);
  for (const i of seen) for (const { to } of graph[i]) seen.add(to);
  return seen.size;
}

export function inspectAgent(world, i) {
  const { agents, graph, history, step, config } = world;
  const s = step - 1; // the last protocol step that ran
  const depth = history.length;
  return {
    id: i,
    belief: agents.belief.map((b) => b[i]),
    committed: agents.committed.map((c) => c[i]),
    stable: agents.stable.map((t) => t[i]),
    commitAfter: config.protocol.commitAfter,
    persuadability: agents.persuadability[i],
    zealot: !!agents.zealot[i],
    observer: !!agents.observer[i],
    groupSize: groupOf(graph, i),
    // What each neighbour's message said at the last protocol step.
    heard: s < 0 ? [] : graph[i].map(({ to, delay }) => ({
      from: to, delay,
      values: history[(s - Math.min(delay, s)) % depth].map((law) => law[to]),
    })),
  };
}
