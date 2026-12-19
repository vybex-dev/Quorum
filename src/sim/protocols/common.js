// Shared by the quorum protocols.

// A quorum is a majority of the full membership, unless split-brain is on (then: a majority of the agent's own group).
export function quorum(world, agent) {
  const size = world.config.protocol.splitBrain
    ? world.groups.sizes[world.groups.group[agent]]
    : world.graph.length;
  return Math.floor(size / 2) + 1;
}

export function peers(world, agent) {
  const g = world.groups.group;
  const out = [];
  for (let i = 0; i < g.length; i++) if (i !== agent && g[i] === g[agent]) out.push(i);
  return out;
}

export function mutate(world) {
  const { agents, laws, rng, config } = world;
  for (let l = 0; l < laws.length; l++) {
    for (let i = 0; i < world.graph.length; i++) {
      if (!agents.zealot[i] && rng.float() < config.protocol.mutation) agents.belief[l][i] = rng.int(laws[l].levels);
    }
  }
}

// Writes a law and checks safety: one register version must never carry two values.
export function apply(world, agent, law, value, key) {
  const seen = world.chosen.get(key);
  if (seen === undefined) world.chosen.set(key, value);
  else if (seen !== value) world.violations++;
  if (world.agents.committed[law][agent] !== value) {
    world.agents.committed[law][agent] = value;
    world.flips++;
  }
}
