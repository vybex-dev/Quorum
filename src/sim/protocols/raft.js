// Monarchy: Raft-style. The "log" is just its latest entry, which holds a value for every law.
import { quorum, peers, mutate, apply } from './common.js';

const HEARTBEAT = 5; // protocol steps
const newer = (a, b) => a.term > b.term || (a.term === b.term && a.index > b.index);

export function createRaft() {
  let nodes, timeout;

  const resetTimer = (world, n) => { n.deadline = world.step + timeout + world.rng.int(timeout * 8); };
  const follow = (n, term) => {
    if (term > n.term) { n.term = term; n.votedFor = -1; }
    n.role = 'follower';
  };

  function applyEntry(world, i, entry) {
    const n = nodes[i];
    if (!newer(entry, n.applied)) return;
    n.applied = entry;
    entry.values.forEach((v, l) => apply(world, i, l, v, `${entry.term}:${entry.index}:${l}`));
  }

  // Plurality of the beliefs reported to the leader, its own counted double.
  function choose(world, leader) {
    const n = nodes[leader];
    return world.agents.belief.map((belief, l) => {
      const counts = new Array(world.laws[l].levels).fill(0);
      counts[belief[leader]] += 2;
      for (const [, reported] of n.reports) counts[reported[l]]++;
      const current = n.entry.values[l];
      let best = current;
      counts.forEach((c, v) => { if (c > counts[best]) best = v; });
      return best;
    });
  }

  function broadcast(world, leader) {
    const n = nodes[leader];
    for (const to of peers(world, leader)) {
      world.mail.send(leader, to, 'append', { term: n.term, entry: n.entry, commit: n.applied });
    }
  }

  function lead(world, i) {
    const n = nodes[i];
    n.role = 'leader';
    n.reports = new Map();
    // Re-stamp the latest entry with the new term so it can be committed safely.
    n.entry = { term: n.term, index: n.entry.index + 1, values: n.entry.values };
    n.acks = new Set([i]);
    n.beat = world.step;
  }

  function campaign(world, i) {
    const n = nodes[i];
    n.term++;
    n.role = 'candidate';
    n.votedFor = i;
    n.votes = new Set([i]);
    resetTimer(world, n);
    if (n.votes.size >= quorum(world, i)) return lead(world, i);
    for (const to of peers(world, i)) {
      world.mail.send(i, to, 'request-vote', { term: n.term, last: { term: n.entry.term, index: n.entry.index } });
    }
  }

  function handle(world, m) {
    const i = m.to, n = nodes[i];
    if (m.term > n.term) follow(n, m.term);
    if (m.kind === 'request-vote') {
      // Election restriction: never vote for someone whose log is older than ours.
      const granted = m.term === n.term && (n.votedFor === -1 || n.votedFor === m.from) && !newer(n.entry, m.last);
      if (granted) { n.votedFor = m.from; resetTimer(world, n); }
      world.mail.send(i, m.from, 'vote', { term: n.term, granted });
    } else if (m.kind === 'vote') {
      if (n.role !== 'candidate' || m.term !== n.term || !m.granted) return;
      n.votes.add(m.from);
      if (n.votes.size >= quorum(world, i)) lead(world, i);
    } else if (m.kind === 'append') {
      if (m.term < n.term) return world.mail.send(i, m.from, 'stale', { term: n.term });
      follow(n, m.term);
      n.leader = m.from;
      resetTimer(world, n);
      if (newer(m.entry, n.entry)) n.entry = m.entry;
      // The commit stamp names an entry; apply it once we hold that entry.
      if (m.commit.term === m.entry.term && m.commit.index === m.entry.index) applyEntry(world, i, m.entry);
      else applyEntry(world, i, m.commit);
      world.mail.send(i, m.from, 'ack', {
        term: n.term, index: m.entry.index, belief: world.agents.belief.map((b) => b[i]),
      });
    } else if (m.kind === 'ack') {
      if (n.role !== 'leader' || m.term !== n.term) return;
      n.reports.set(m.from, m.belief);
      if (m.index === n.entry.index) n.acks.add(m.from);
    }
  }

  return {
    name: 'raft',
    init(world) {
      timeout = 2 * world.mail.span + 2 * HEARTBEAT;
      nodes = world.graph.map((_, i) => ({
        term: 0, role: 'follower', votedFor: -1, leader: -1,
        entry: { term: 0, index: 0, values: world.laws.map((_, l) => world.agents.committed[l][i]) }, // what this agent already treats as law
        applied: { term: 0, index: 0 },
        votes: new Set(), acks: new Set(), reports: new Map(), beat: 0, deadline: 0,
      }));
      for (const n of nodes) resetTimer(world, n);
    },
    step(world) {
      mutate(world);
      world.mail.deliver((m) => handle(world, m));
      nodes.forEach((n, i) => {
        if (n.role !== 'leader') {
          if (world.step >= n.deadline) campaign(world, i);
          return;
        }
        if (n.acks.size >= quorum(world, i) && newer(n.entry, n.applied)) {
          applyEntry(world, i, n.entry);
          broadcast(world, i);
        }
        if (world.step >= n.beat) {
          n.beat = world.step + HEARTBEAT;
          const settled = !newer(n.entry, n.applied);
          if (settled && n.reports.size + 1 >= quorum(world, i)) {
            const values = choose(world, i);
            if (values.some((v, l) => v !== n.entry.values[l])) {
              n.entry = { term: n.term, index: n.entry.index + 1, values };
              n.acks = new Set([i]);
            }
          }
          broadcast(world, i);
        }
      });
    },
    onLinksChanged() {},
    info(i) {
      const n = nodes[i];
      return `${n.role}, term ${n.term}, last heard leader: ${n.role === 'leader' ? 'itself' : n.leader < 0 ? 'none' : `agent ${n.leader}`}`;
    },
    leaders: () => nodes.flatMap((n, i) => (n.role === 'leader' ? [i] : [])),
    terms: () => nodes.map((n) => [n.role, n.term]),
    canCommit(world, i) {
      const group = world.groups.group;
      return nodes.some((n, j) => n.role === 'leader' && group[j] === group[i])
        && world.groups.sizes[group[i]] >= quorum(world, i);
    },
    state: () => nodes.flatMap((n) => [n.term, n.votedFor, n.entry.term, n.entry.index, ...n.entry.values, n.applied.term, n.applied.index, n.deadline]),
  };
}
