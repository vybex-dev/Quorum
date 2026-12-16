import { gossipStep } from './gossip.js';
import { createRaft } from './raft.js';
import { createPaxos } from './paxos.js';

const createGossip = () => ({
  name: 'gossip',
  init() {},
  step: gossipStep, // advances world.step itself
  onLinksChanged() {},
  info: () => '',
  leaders: () => [],
  canCommit: () => true,
  state: () => [],
});

export const protocols = { gossip: createGossip, raft: createRaft, paxos: createPaxos };
