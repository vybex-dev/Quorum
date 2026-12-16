// Senate: Paxos-style. Each law is its own sequence of single-decree rounds ("slots").
import { quorum, peers, mutate, apply } from './common.js';

const ANTI_ENTROPY = 10; // protocol steps between "here is what I know" messages

export function createPaxos() {
  let acceptor, learned, proposer, patience;

  function learn(world, i, law, slot, value) {
    if (slot <= learned[law][i]) return;
    learned[law][i] = slot;
    apply(world, i, law, value, `${law}:${slot}`);
  }

  // Acceptor state for one slot. A newer slot means the older one is already decided.
  function seat(i, law, slot) {
    let a = acceptor[law][i];
    if (slot > a.slot) a = acceptor[law][i] = { slot, promised: 0, ballot: 0, value: 0 };
    return a.slot === slot ? a : null;
  }

  function onPrepare(world, i, m) {
    const known = learned[m.law][i];
    if (m.slot <= known) {
      return world.mail.send(i, m.from, 'learn', { law: m.law, slot: known, value: world.agents.committed[m.law][i] });
    }
    const a = seat(i, m.law, m.slot);
    if (!a || m.ballot <= a.promised) return;
    a.promised = m.ballot;
    world.mail.send(i, m.from, 'promise', { law: m.law, slot: m.slot, ballot: m.ballot, prior: a.ballot, value: a.value });
  }

  function onAccept(world, i, m) {
    if (m.slot <= learned[m.law][i]) return;
    const a = seat(i, m.law, m.slot);
    if (!a || m.ballot < a.promised) return;
    a.promised = a.ballot = m.ballot;
    a.value = m.value;
    world.mail.send(i, m.from, 'accepted', { law: m.law, slot: m.slot, ballot: m.ballot });
  }

  function onPromise(world, i, m) {
    const p = proposer[m.law][i];
    if (!p || p.phase !== 1 || p.ballot !== m.ballot || p.slot !== m.slot) return;
    p.votes.add(m.from);
    if (m.prior > p.prior) { p.prior = m.prior; p.value = m.value; } // must adopt it
    if (p.votes.size < quorum(world, i)) return;
    p.phase = 2;
    p.votes = new Set();
    const message = { law: m.law, slot: p.slot, ballot: p.ballot, value: p.value };
    for (const to of peers(world, i)) world.mail.send(i, to, 'accept', message);
    onAccept(world, i, { ...message, from: i });
  }

  function onAccepted(world, i, m) {
    const p = proposer[m.law][i];
    if (!p || p.phase !== 2 || p.ballot !== m.ballot || p.slot !== m.slot) return;
    p.votes.add(m.from);
    if (p.votes.size < quorum(world, i)) return;
    learn(world, i, m.law, p.slot, p.value);
    for (const to of peers(world, i)) world.mail.send(i, to, 'learn', { law: m.law, slot: p.slot, value: p.value });
    proposer[m.law][i] = null;
  }

  function propose(world, i, law) {
    const n = world.graph.length;
    const slot = learned[law][i] + 1;
    const round = 1 + Math.floor(Math.max(seat(i, law, slot)?.promised ?? 0, proposer[law][i]?.ballot ?? 0) / n);
    const ballot = round * n + i; // unique to this agent
    proposer[law][i] = { slot, ballot, phase: 1, votes: new Set(), prior: 0, value: world.agents.belief[law][i], until: world.step + patience };
    const message = { law, slot, ballot };
    for (const to of peers(world, i)) world.mail.send(i, to, 'prepare', message);
    onPrepare(world, i, { ...message, from: i });
  }

  const handlers = {
    prepare: (w, m) => onPrepare(w, m.to, m),
    promise: (w, m) => onPromise(w, m.to, m),
    accept: (w, m) => onAccept(w, m.to, m),
    accepted: (w, m) => onAccepted(w, m.to, m),
    learn: (w, m) => learn(w, m.to, m.law, m.slot, m.value),
  };

  return {
    name: 'paxos',
    init(world) {
      patience = 4 * world.mail.span + 4;
      const each = (f) => world.laws.map(() => world.graph.map(f));
      acceptor = each(() => ({ slot: 0, promised: 0, ballot: 0, value: 0 }));
      proposer = each(() => null);
      learned = world.laws.map(() => new Int32Array(world.graph.length));
    },
    step(world) {
      const { rng, agents, config } = world;
      mutate(world);
      world.mail.deliver((m) => handlers[m.kind](world, m));
      for (let law = 0; law < world.laws.length; law++) {
        for (let i = 0; i < world.graph.length; i++) {
          const p = proposer[law][i];
          if (p && world.step >= p.until) {
            proposer[law][i] = null;
          }
          // Dissatisfied agents now and then put their belief to the Senate.
          if (!proposer[law][i] && agents.belief[law][i] !== agents.committed[law][i]
              && rng.float() < config.protocol.proposeRate / world.graph.length) {
            propose(world, i, law);
          }
          if ((world.step + i) % ANTI_ENTROPY === 0 && learned[law][i] > 0) {
            const up = world.graph[i].filter((l) => l.up);
            if (up.length) {
              world.mail.send(i, up[rng.int(up.length)].to, 'learn', { law, slot: learned[law][i], value: agents.committed[law][i] });
            }
          }
        }
      }
    },
    onLinksChanged() {},
    info: (i) => `decided rounds: ${learned.map((s) => s[i]).join(' / ')}, proposing: ${proposer.some((p) => p[i]) ? 'yes' : 'no'}`,
    leaders: () => [...new Set(proposer.flatMap((law) => law.flatMap((p, i) => (p ? [i] : []))))],
    canCommit: (world, i) => world.groups.sizes[world.groups.group[i]] >= quorum(world, i),
    state: () => [
      ...learned.flatMap((s) => [...s]),
      ...acceptor.flat().flatMap((a) => [a.slot, a.promised, a.ballot, a.value]),
      ...proposer.flat().flatMap((p) => (p ? [p.ballot, p.phase, p.votes.size] : [0, 0, 0])),
    ],
  };
}
