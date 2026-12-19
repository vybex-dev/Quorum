// Democracy. Every vote, each agent looks at its own belief and at a few neighbours' (slightly delayed) beliefs and adopts
// the most common one (plurality) or the middle one (median). It commits a belief once it has stayed unchanged for
// `commitAfter` votes. There are no leaders and no messages: just neighbours influencing neighbours.
export function plurality(values, own, rng) {
  const counts = new Map();
  let best = 0;
  for (const v of values) {
    const c = (counts.get(v) || 0) + 1;
    counts.set(v, c);
    if (c > best) best = c;
  }
  if (counts.get(own) === best) return own; // keep own belief on a tie
  const tied = [...counts.keys()].filter((v) => counts.get(v) === best);
  return tied[rng.int(tied.length)];
}

export function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1];
}

export function gossipStep(world) {
  const { config, rng, agents, graph, history, step } = world;
  const { rule, mutation, commitAfter } = config.protocol;
  const { drop } = config.network;
  const depth = history.length;
  const now = history[step % depth];
  for (let law = 0; law < now.length; law++) now[law].set(agents.belief[law]);

  for (let law = 0; law < agents.belief.length; law++) {
    const levels = world.laws[law].levels;
    for (let i = 0; i < graph.length; i++) {
      const own = now[law][i];
      let next = own;
      if (!agents.zealot[i]) {
        if (rng.float() < mutation) {
          next = rng.int(levels);
        } else if (rng.float() < agents.persuadability[i]) {
          const values = [own];
          for (const { to, delay, up } of graph[i]) {
            if (!up || (drop > 0 && rng.float() < drop)) continue;
            values.push(history[(step - Math.min(delay, step) + depth) % depth][law][to]);
          }
          // Look at a random sample of neighbours, without repeats.
          const size = config.protocol.sample;
          if (size && values.length - 1 > size) {
            for (let a = 1; a <= size; a++) {
              const b = a + rng.int(values.length - a);
              [values[a], values[b]] = [values[b], values[a]];
            }
            values.length = size + 1;
          }
          next = rule === 'median' ? median(values) : plurality(values, own, rng);
        }
      }
      agents.belief[law][i] = next;
      agents.stable[law][i] = next === own ? Math.min(agents.stable[law][i] + 1, 255) : 0;
      if (agents.stable[law][i] >= commitAfter && agents.committed[law][i] !== next) {
        agents.committed[law][i] = next;
        world.flips++;
      }
    }
  }
  world.step++;
}
