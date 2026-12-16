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
