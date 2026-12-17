// Flattens a config into the array of numbers the Rust core takes (see Params::from_slice in core/src/world.rs).
// Only gossip worlds and the default law definitions are supported by the core.
const TOPOLOGY = { knn: 0, 'small-world': 1, clustered: 2, islands: 3 };

export function toParams(config) {
  const { world, agents, network, protocol, objects, events } = config;
  if (protocol.name !== 'gossip') throw new Error(`the wasm core only runs gossip, not ${protocol.name}`);
  const flat = [
    world.width, world.height, world.cell, agents.count, agents.observerRatio, agents.sightRadius, agents.zealotRatio,
    TOPOLOGY[network.topology ?? 'small-world'], network.k, network.rewire, network.bridge ?? 0.04, network.bridges ?? 3,
    network.latency[0], network.latency[1], network.drop, protocol.rule === 'median' ? 1 : 0, protocol.stepInterval,
    protocol.sample, protocol.mutation, protocol.commitAfter, objects.count, agents.speed ?? 0, agents.liarRatio,
  ];
  for (const e of events) flat.push(e.tick, e.type === 'partition' ? 0 : 1, e.cut ? e.cut.x : 0);
  return Float64Array.from(flat);
}
