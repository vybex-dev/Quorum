# Decisions (M0)

- Voting rule: the design says "majority or median". Both are implemented. Plurality (ties keep own belief) is the default because median pulls universes toward mid-range.
- Network: built from spatial nearest neighbours, then rewired, so that regions form on screen.
- Latency: neighbours are read as they were 1 to 3 protocol steps ago (history buffer). A real message queue can come with M2/M3.
- Update chance per step equals persuadability. Zealots (stubbornness 1) never change; all others have stubbornness 0.
- Commit: a belief is committed after it is unchanged for 5 protocol steps.
- Field: nearest agent per cell, computed once by brute force since agents do not move. Spatial hash not needed yet.
- Friction: velocity is multiplied by (1 - friction * dt). Restitution is 1.
- Balls come to rest as friction drains energy, so there is a "Kick balls" input. It is logged by tick for replay.
- Tests use Node's built-in runner instead of Vitest, and there is no bundler: nothing to install.
- Drop probability is left out until M2.

# Decisions (M1)

- Rift effects are cosmetic only (section 8.2). No impulses or strain yet.
- Rifts are drawn for any difference; strength sets width and brightness. Weights are 1 per law.
- Rifts are derived from committed values and are not part of the state hash.
- Inspector "messages" are the neighbour values read at the last vote, since M0 has no message queue.
- "Step vote" was added because one tick usually changes no beliefs.

# Decisions (M2)

- The default schedule is the one in section 10.6: cut at x = 800 at tick 3000, heal at tick 9000.
- A cut takes down every link crossing the line, including rewired long links. Messages on those links are lost.
- West and east are always split at the middle of the world.
- Time to consensus means the first vote at which all 200 committed values are equal.
- Link drop probability is supported, default 0.
- Saved universes and CSV export from the browser are left for M7.
- Fix: each vote now samples 3 random neighbours, as section 7.5 says. M0 and M1 read all neighbours, which froze the world into small patches and hid the effect of cuts and heals. 0 means read all.

# Decisions (M3)

- Quorum protocols send real messages over the shortest path of up links; delay is the sum of link latencies. Messages caught by a cut are lost. Gossip still uses its history buffer.
- Quorum is a majority of all 200 agents, or of the current group in split-brain mode.
- Raft: one leader and one log for all laws, and only the latest log entry is kept.
- Paxos: each law has its own numbered rounds. Agents occasionally send what they have learned to a neighbour so healed groups catch up.
- Paxos proposal rate is 0.03 per vote across the whole population, so that rounds usually finish.
- Zealots keep their belief but vote and acknowledge like everyone else.
- Raft election timeouts are spread over a wide window (T to 9T): with 200 agents a narrow one caused repeated split votes and a slow first law.

# Decisions (M4)

- Liars are an exact share of the agents (round(ratio x 200)), picked by a seeded shuffle that draws nothing when the share is 0, so earlier universes are unchanged. Only the PBFT module uses them; the other cosmologies ignore the honest flag.
- PBFT quorum is more than two thirds of the full membership (134 of 200), or of the group in split-brain mode. Like Raft, one entry holds a value for every law, and only the latest entry is kept.
- Primary of view v is agent v mod 200. Honest primaries propose the plurality of fresh belief reports (their own counted double) once reports from a quorum have arrived.
- Liar behaviour: as primary they send two different random proposals to even and odd neighbours; as replicas they vote only for one shared poison value, never for the real one; they stay silent in view changes and checkpoints; their committed value is simply their own belief.
- Primary failure is detected by heartbeat (silence) or by an accepted pre-prepare that does not execute in time. Timeouts double on each attempt, up to 16 times. A replica joins a view change when f + 1 others ask for it and enters the view at a quorum.
- A new primary re-proposes the prepared entry with the highest view among the view-change records, and a replica that prepared a value for a slot refuses a different one in a later view.
- Signatures are idealised: a registry of commit certificates and view-change certificates, written only by honest replicas, lets checkpoint messages move state to replicas that fell behind (for example after a heal). Liars cannot forge entries.
- Result: the breakdown is a cliff, not a slope. With 200 agents every seed commits at 66 liars (33.0%) and none at 67 (33.5%), because the honest agents can no longer make 134. No safety violations in any run. Both halves of a cut freeze if neither has 134 agents, a harsher CAP trade than Raft or Paxos (a 62/38 cut freezes everyone).
- Physics is not frozen during a view change; only commits stop. The design table says physics freezes during a view change, which here follows from commits stopping while the old committed values stay in force.

# Decisions (M5)

- Laws are indexed by `LAW` in config.js. Beliefs for all five laws are drawn at start, so universes differ from M0 to M4 for the same seed. Rift weights are 1 per law.
- gravity_angle: 16 levels of 22.5 degrees, level 0 pulls straight down and levels go clockwise on screen. It is circular: rifts treat level 15 as next to level 0. Gossip median still works on raw level numbers, which is meaningless across the wrap-around; plurality is the default.
- speed_limit: 32 levels from 50 to 2000 units/s, applied after gravity and friction. A ball is clamped as soon as it enters a slower cell.
- persistence: two levels, level 1 means "keeps existing".
- Observation: a field cell is observed if its centre is within 120 units of an observer, computed once because agents do not move. An object is observed if its cell is. The player's viewport is not an observer yet: it would be an input and a rendering concern, and the design lists the observation model as open question 1.
- Superposition: `fog` is the position variance, 0 for a normal object. It starts at 100 units squared, grows 1500 per second and is capped at 90000 (standard deviation 300). The mean keeps moving under the laws. A superposed object does not collide with anything. Collapse draws a Gaussian offset and clamps it into the world; overlaps are then resolved by the normal collision step.
- Which cell's persistence applies: the one containing the mean position.
- Physics has its own seeded stream (`physicsRng`, seed + ":physics") for collapse and kicks. Sharing the vote stream let objects in one half change votes in the other half and broke the cut-isolation test. Both streams are in the state hash, and fog is too.
- Sight overlay and direction arrows are drawing aids only and are not part of the state.

# Decisions (M6)

- Whisper (section 9.2): the agent adopts with probability equal to its persuadability, using the vote stream (`world.rng`), and never if it is a zealot. Adopting sets the belief and resets the stable-step counter; the whisper does not touch committed values, so what it does next is entirely the protocol's business. No protocol needed an `onWhisper` hook.
- "Only one whisper can be active at a time" is read as the 120-tick cooldown: the next whisper is allowed 120 ticks after the last one. Refused whispers (cooldown or invalid) change nothing and are not logged. The adoption roll happens even for zealots so the random stream does not depend on who is chosen.
- Inputs are replayed with `replayInput` (kick, whisper, partition, heal). `whisperReadyAt` is part of the state hash.
- Gossip cannot be pushed by whispers: a lone heretic is outvoted and drops the belief within a few votes, and repeated whispers at a stalemate border did not move it in six seeds. So the scenarios use Paxos, Raft and PBFT, where one agent or a few votes can change the outcome. Gossip scenarios (for instance inverting gravity over the northern half) need a world already at a tipping point and are left for later.
- Scenarios start from a prepared world: every law uniform except the ones the story needs, no mutation, 2% zealots, then the protocol is restarted from that state. Fixed seeds, so a scenario is the same puzzle every time. `startScenario(id, seed)` takes another seed for tests.
- Goal: 95% of eligible agents (honest ones only in Byzantine Invasion) committed to the target level, unbroken for 180 ticks. Time to goal is the tick at which that final run began. Time limits: 120, 150, 120, 180 and 240 seconds.
- Score: max(0, 1000 - 2 x seconds - 75 x whispers - collateral). Collateral is the most rift cells (edges between cells with different committed values) ever seen on laws other than the target law, sampled every 30 ticks. A scenario is lost when time runs out, and a loss scores 0.
- Lone Prophet and Frozen Realm use `proposeRate` 3 (instead of 0.03) so that a single dissatisfied agent proposes within about ten seconds; at the default it would take minutes.
- Frozen Realm: the cut is at x = 700, which leaves 87 agents in the west, fewer than the 101 needed. Heal is the only Architect action offered, and the network heals by itself at 60 seconds.
- Byzantine Invasion: liars hold a neutral belief on the target law so they cannot flip anything by themselves, and the other laws are uniform, so any rift on them is the player's doing.
- Opening a scenario preselects the target law and level in the whisper row, shows that law on the map, and turns on "Dot size = persuadability". The sim and UI never read a clock for scenarios: the timer counts ticks.
- Dot size scales with persuadability (3 to 12 units), a shape cue, not only colour.
- Fix (M5): Raft's first log entry held two zeros, so it never voted on the three new laws. It now holds one entry per law.
- Fix (M5): Raft's first log entry used to be all zeros, which every Raft world briefly committed on every law before its first real vote. Each agent's entry now starts from the values it already treats as law. Raft universes from earlier milestones therefore differ for the same seed.
