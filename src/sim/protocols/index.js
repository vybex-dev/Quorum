// The four "cosmologies": ways for agents to agree on the laws. Each protocol is an object with the same shape
// (init, step, onLinksChanged, info, leaders, canCommit, state), so the world and the UI treat them alike.
//   gossip  Democracy   neighbours copy each other             (gossip.js)
//   raft    Monarchy    an elected leader decides              (raft.js)
//   paxos   Senate      proposals need a majority              (paxos.js)
//   pbft    Paranoia    survives liars, needs two thirds       (pbft.js)
import { gossipStep } from './gossip.js';
import { createRaft } from './raft.js';
import { createPaxos } from './paxos.js';
import { createPbft } from './pbft.js';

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

export const protocols = { gossip: createGossip, raft: createRaft, paxos: createPaxos, pbft: createPbft };
