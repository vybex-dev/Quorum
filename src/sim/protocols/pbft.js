// Paranoia: PBFT-style. One sequence of entries, each holding a value for every law (like the Raft module).
// Phases: pre-prepare, prepare, commit, with view changes when the primary is faulty or silent.
// Liars (agents.honest[i] === 0) equivocate as primary and vote for a shared poison value as replicas.
//
// Signatures are idealised: `certs` and `views` are registries of facts that a real system would prove
// with signed certificates. Only honest replicas add to them, so liars cannot forge a commit or a view.
import { mutate, apply, peers } from './common.js';

const REPORT = 4; // protocol steps between belief reports to the primary
const BEAT = 5; // protocol steps between primary heartbeats
const ANTI = 8; // protocol steps between checkpoint messages to one neighbour

const keyOf = (values) => values.join(',');

// More than two thirds of the full membership (or of the group in split-brain mode); f + 1 is one more than the liars tolerated.
function sizes(world, i) {
  const size = world.config.protocol.splitBrain ? world.groups.sizes[world.groups.group[i]] : world.graph.length;
  return { q: Math.floor((2 * size) / 3) + 1, f1: Math.floor((size - 1) / 3) + 1 };
}

export function createPbft() {
  let nodes, timeout, resend, fresh, poison, poisonKey, topView = 0;
  const certs = new Set(); // `${seq}:${key}` of entries that gathered a commit quorum
  const views = new Set([0]); // views that gathered a view-change quorum

  const primaryOf = (world, view) => view % world.graph.length;
  const tallyOf = (n, view, seq) => {
    const id = `${view}:${seq}`;
    let t = n.tally.get(id);
    if (!t) n.tally.set(id, (t = { prepare: new Map(), commit: new Map() }));
    return t;
  };
  const vote = (n, phase, view, seq, key, from) => {
    const t = tallyOf(n, view, seq);
    if (!t[phase].has(key)) t[phase].set(key, new Set());
    t[phase].get(key).add(from);
  };
  const broadcast = (world, i, kind, body) => {
    for (const to of peers(world, i)) world.mail.send(i, to, kind, body);
  };
  const arm = (world, n) => { if (n.deadline === null) n.deadline = world.step + timeout * n.backoff; };

  function execute(world, i, seq, values, view) {
    const n = nodes[i];
    if (seq <= n.applied.seq) return;
    values.forEach((v, l) => apply(world, i, l, v, `${seq}:${l}`));
    n.applied = { seq, values };
    if (n.pre && n.pre.seq <= seq) n.pre = null;
    if (n.prepared && n.prepared.seq <= seq) n.prepared = null;
    if (n.inflight && n.inflight.seq <= seq) n.inflight = null;
    n.deadline = null;
    n.backoff = 1;
    for (const id of n.tally.keys()) if (Number(id.split(':')[1]) <= seq) n.tally.delete(id);
    if (view > n.view && views.has(view)) enterView(world, i, view);
  }

  // Prepared once a quorum of prepares matches the accepted pre-prepare; executed once a quorum of commits does.
  function check(world, i) {
    const n = nodes[i];
    if (!n.pre) return;
    const { view, seq, key, values } = n.pre;
    const t = n.tally.get(`${view}:${seq}`);
    if (!t) return;
    const { q } = sizes(world, i);
    if (!n.sentCommit && (t.prepare.get(key)?.size || 0) >= q) {
      n.sentCommit = true;
      n.prepared = { view, seq, key, values };
      vote(n, 'commit', view, seq, key, i);
      broadcast(world, i, 'commit', { view, seq, key });
    }
    if (n.sentCommit && (t.commit.get(key)?.size || 0) >= q) {
      certs.add(`${seq}:${key}`);
      execute(world, i, seq, values, view);
    }
  }

  function onPrePrepare(world, i, m) {
    const n = nodes[i];
    if (m.view !== n.view || m.from !== primaryOf(world, m.view) || m.seq <= n.applied.seq) return;
    const key = keyOf(m.values);
    if (n.pre) {
      // One entry at a time. A repeat of the accepted one is answered again in case the first answer was lost.
      if (n.pre.seq === m.seq && n.pre.key === key && m.from !== i) {
        broadcast(world, i, 'prepare', { view: n.view, seq: m.seq, key });
        if (n.sentCommit) broadcast(world, i, 'commit', { view: n.view, seq: m.seq, key });
      }
      return;
    }
    // A replica that prepared a value for this slot in an earlier view never accepts a different one.
    if (n.prepared && n.prepared.seq === m.seq && n.prepared.key !== key) return;
    n.pre = { view: m.view, seq: m.seq, key, values: m.values };
    n.sentCommit = false;
    arm(world, n);
    vote(n, 'prepare', m.view, m.seq, key, i);
    broadcast(world, i, 'prepare', { view: m.view, seq: m.seq, key });
    check(world, i);
  }

  // Plurality of the fresh reports, the primary's own belief counted double.
  function choose(world, i) {
    const n = nodes[i];
    return world.agents.belief.map((belief, l) => {
      const counts = new Array(world.laws[l].levels).fill(0);
      counts[belief[i]] += 2;
      for (const r of n.reports.values()) if (world.step - r.at <= fresh) counts[r.belief[l]]++;
      let best = n.applied.values ? n.applied.values[l] : belief[i];
      counts.forEach((c, v) => { if (c > counts[best]) best = v; });
      return best;
    });
  }

  function propose(world, i, seq, values) {
    const n = nodes[i];
    n.inflight = { seq, values, sentAt: world.step };
    broadcast(world, i, 'pre-prepare', { view: n.view, seq, values });
    onPrePrepare(world, i, { view: n.view, seq, values, from: i });
  }

  function enterView(world, i, view) {
    const n = nodes[i];
    if (view <= n.view) return;
    n.view = view;
    n.target = Math.max(n.target, view);
    n.pre = null;
    n.sentCommit = false;
    n.inflight = null;
    n.must = null;
    n.reports = new Map();
    n.deadline = null;
    n.heard = world.step;
    for (const id of n.tally.keys()) if (Number(id.split(':')[0]) < view) n.tally.delete(id);
    for (const [from, r] of n.vc) if (r.target < view) n.vc.delete(from);
    if (primaryOf(world, view) !== i) return;
    // The new primary must carry over anything that may already have been committed.
    const records = [...n.vc.values()];
    const base = Math.max(n.applied.seq, ...records.map((r) => r.applied));
    let best = n.prepared && n.prepared.seq > base ? n.prepared : null;
    for (const r of records) if (r.prepared && r.prepared.seq > base && (!best || r.prepared.view > best.view)) best = r.prepared;
    if (best) n.must = { seq: best.seq, values: best.values };
  }

  function sendViewChange(world, i, target) {
    const n = nodes[i];
    n.target = target;
    const record = { target, applied: n.applied.seq, prepared: n.prepared && { view: n.prepared.view, seq: n.prepared.seq, values: n.prepared.values } };
    n.vc.set(i, record);
    broadcast(world, i, 'view-change', record);
    evaluateViews(world, i);
  }

  function evaluateViews(world, i) {
    const n = nodes[i];
    const { q, f1 } = sizes(world, i);
    const targets = [...n.vc.values()].map((r) => r.target).sort((a, b) => b - a);
    // f + 1 replicas asking for a view means at least one honest one did: join them.
    if (targets.length >= f1 && targets[f1 - 1] > Math.max(n.view, n.target)) return sendViewChange(world, i, targets[f1 - 1]);
    if (targets.length >= q && targets[q - 1] > n.view) {
      views.add(targets[q - 1]);
      topView = Math.max(topView, targets[q - 1]);
      enterView(world, i, targets[q - 1]);
    }
  }

  function onHonest(world, m) {
    const i = m.to, n = nodes[i];
    if (m.kind === 'pre-prepare') onPrePrepare(world, i, m);
    else if (m.kind === 'prepare' || m.kind === 'commit') {
      if (m.view !== n.view) return;
      vote(n, m.kind, m.view, m.seq, m.key, m.from);
      check(world, i);
    } else if (m.kind === 'beat') {
      if (m.view === n.view) { n.heard = world.step; n.backoff = 1; }
    } else if (m.kind === 'report') {
      if (m.view === n.view && primaryOf(world, n.view) === i) n.reports.set(m.from, { belief: m.belief, at: world.step });
    } else if (m.kind === 'view-change') {
      const old = n.vc.get(m.from);
      if (!old || m.target > old.target) n.vc.set(m.from, { target: m.target, applied: m.applied, prepared: m.prepared });
      evaluateViews(world, i);
    } else if (m.kind === 'checkpoint') {
      // State transfer: valid only with the commit certificate (and, for a newer view, its view-change certificate).
      if (m.seq > n.applied.seq && certs.has(`${m.seq}:${keyOf(m.values)}`)) execute(world, i, m.seq, m.values, m.view);
    }
  }

  // Liars: every vote goes to the coalition's poison value, never to the real one.
  function onLiar(world, m) {
    const n = nodes[m.to];
    if (m.kind === 'view-change' || m.kind === 'report' || m.kind === 'checkpoint' || m.kind === 'beat') return;
    n.seen = Math.max(n.seen, m.seq);
    const id = `${m.view}:${m.seq}`;
    if (n.voted.has(id) || m.kind === 'commit') return;
    if (n.voted.size > 64) n.voted.clear();
    n.voted.add(id);
    broadcast(world, m.to, 'prepare', { view: m.view, seq: m.seq, key: poisonKey });
    broadcast(world, m.to, 'commit', { view: m.view, seq: m.seq, key: poisonKey });
  }

  function stepHonest(world, i) {
    const n = nodes[i];
    const { agents } = world;
    const step = world.step;
    const { q } = sizes(world, i);
    if ((step + i) % REPORT === 0 && primaryOf(world, n.view) !== i) world.mail.send(i, primaryOf(world, n.view), 'report', { view: n.view, belief: agents.belief.map((b) => b[i]) });
    if (n.deadline !== null && step >= n.deadline) {
      n.backoff = Math.min(16, n.backoff * 2);
      n.deadline = step + timeout * n.backoff;
      sendViewChange(world, i, Math.max(n.target, n.view) + 1);
    }
    if (primaryOf(world, n.view) === i) {
      n.heard = step;
      if (step % BEAT === 0) broadcast(world, i, 'beat', { view: n.view });
    } else if (n.deadline === null && step - n.heard > timeout * n.backoff) {
      // No sign of life from the primary: ask for the next view.
      n.heard = step;
      n.backoff = Math.min(16, n.backoff * 2);
      sendViewChange(world, i, Math.max(n.target, n.view) + 1);
    }
    if (primaryOf(world, n.view) === i) {
      if (n.inflight) {
        if (step >= n.inflight.sentAt + resend) {
          n.inflight.sentAt = step;
          broadcast(world, i, 'pre-prepare', { view: n.view, seq: n.inflight.seq, values: n.inflight.values });
        }
      } else if (n.must) {
        const { seq, values } = n.must;
        n.must = null;
        if (seq > n.applied.seq) propose(world, i, seq, values);
      } else if (!n.pre && n.reports.size + 1 >= q) {
        const values = choose(world, i);
        if (!n.applied.values || values.some((v, l) => v !== n.applied.values[l])) propose(world, i, n.applied.seq + 1, values);
      }
    }
    if ((step + i) % ANTI === 0 && n.applied.seq > 0) {
      const up = world.graph[i].filter((l) => l.up);
      if (up.length) world.mail.send(i, up[world.rng.int(up.length)].to, 'checkpoint', { seq: n.applied.seq, values: n.applied.values, view: n.view });
    }
  }

  function stepLiar(world, i) {
    const n = nodes[i];
    n.view = topView; // the coalition watches the view-change certificates
    // They set their own corner of the world to whatever they currently believe.
    world.laws.forEach((_, l) => {
      if (world.agents.committed[l][i] !== world.agents.belief[l][i]) { world.agents.committed[l][i] = world.agents.belief[l][i]; world.flips++; }
    });
    if (primaryOf(world, n.view) !== i || world.step < n.next) return;
    n.next = world.step + resend;
    const seq = n.seen + 1;
    if (!n.lie || n.lie.seq !== seq || n.lie.view !== n.view) {
      const pick = () => world.laws.map((law) => world.rng.int(law.levels));
      n.lie = { seq, view: n.view, even: pick(), odd: pick() };
    }
    // Different beliefs to different neighbours.
    for (const to of peers(world, i)) {
      world.mail.send(i, to, 'pre-prepare', { view: n.view, seq, values: to % 2 ? n.lie.odd : n.lie.even });
    }
  }

  return {
    name: 'pbft',
    init(world) {
      timeout = 6 * world.mail.span + 12;
      resend = 2 * world.mail.span + 2;
      fresh = 4 * REPORT + 2 * world.mail.span;
      poison = world.laws.map((law) => (world.agents.honest.includes(0) ? world.rng.int(law.levels) : 0));
      poisonKey = keyOf(poison);
      nodes = world.graph.map(() => ({
        view: 0, heard: 0, target: 0, applied: { seq: 0, values: null }, backoff: 1, deadline: null,
        pre: null, sentCommit: false, prepared: null, tally: new Map(), vc: new Map(),
        reports: new Map(), inflight: null, must: null,
        seen: 0, voted: new Set(), next: 0, lie: null, // liars only
      }));
    },
    step(world) {
      mutate(world);
      world.mail.deliver((m) => (world.agents.honest[m.to] ? onHonest(world, m) : onLiar(world, m)));
      for (let i = 0; i < nodes.length; i++) {
        if (world.agents.honest[i]) stepHonest(world, i);
        else stepLiar(world, i);
      }
    },
    onLinksChanged() {},
    info(i) {
      const n = nodes[i];
      const p = n.view % nodes.length;
      return `view ${n.view} (primary agent ${p}), executed entry ${n.applied.seq}${n.deadline !== null ? ', waiting on the primary' : ''}`;
    },
    leaders: () => nodes.flatMap((n, i) => (n.view % nodes.length === i ? [i] : [])),
    views: () => nodes.map((n) => n.view),
    applied: () => nodes.map((n) => n.applied.seq),
    canCommit(world, i) {
      const g = world.groups.group;
      let honest = 0;
      for (let j = 0; j < g.length; j++) if (g[j] === g[i] && world.agents.honest[j]) honest++;
      return honest >= sizes(world, i).q;
    },
    state: () => [
      certs.size, views.size,
      ...nodes.flatMap((n) => [n.view, n.target, n.applied.seq, n.deadline ?? -1, n.pre ? n.pre.seq : 0, n.prepared ? n.prepared.seq : 0, n.tally.size, n.vc.size, n.heard, n.seen, n.next]),
    ],
  };
}
