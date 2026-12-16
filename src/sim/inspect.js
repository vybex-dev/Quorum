// Read-only view of one agent for the inspector.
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
    liar: !agents.honest[i],
    observer: !!agents.observer[i],
    status: world.protocol.info(i),
    messages: world.mail.recent[i].slice().reverse(),
    groupSize: world.groups.sizes[world.groups.group[i]],
    // What each neighbour was saying at the last protocol step (the vote samples some of them).
    heard: s < 0 || world.protocol.name !== 'gossip' ? [] : graph[i].map(({ to, delay, up }) => ({
      from: to, delay, up,
      values: history[(s - Math.min(delay, s)) % depth].map((law) => law[to]),
    })),
  };
}
