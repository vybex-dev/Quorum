# Design decisions

Why Quorum works the way it does. This is a **log**: it was written one milestone at a time (M0 to M8) as the project grew, and each milestone added a layer to the one before. Newest decisions sit at the bottom and sometimes refine or replace older ones, so when two entries disagree, trust the later one.

Phrases like "the design says" or "the design table" refer to the original design document that Quorum was built from; it is not part of this repository.

You do not need to read this to use or change the project. Read it when you ask "why on earth is it done like that?".

| Milestone | Added | In the code |
|---|---|---|
| M0 | Agents, gossip voting, the map field, balls | `world.js`, `protocols/gossip.js`, `field.js`, `physics.js` |
| M1 | Rifts, the inspector | `rifts.js`, `inspect.js` |
| M2 | Network cuts and heals | `graph.js`, `world.js` |
| M3 | Raft (Monarchy) and Paxos (Senate) | `protocols/raft.js`, `protocols/paxos.js`, `network.js` |
| M4 | PBFT (Paranoia) and liars | `protocols/pbft.js` |
| M5 | Five laws, observation, fog | `config.js`, `physics.js` |
| M6 | Whispers and the five puzzles | `scenarios.js`, `world.js` |
| M7 | Research mode, topologies, share links | `experiments.js`, `share.js`, `graph.js` |
| M8 | The Rust core, 20,000 agents, moving agents | `core/`, `wasm.js`, `workers/sim-wasm.worker.js` |

## M0 · Gossip basics: voting, network, field, balls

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

## M1 · Rifts and the inspector

- Rift effects are cosmetic only. No impulses or strain yet.
- Rifts are drawn for any difference; strength sets width and brightness. Weights are 1 per law.
- Rifts are derived from committed values and are not part of the state hash.
- Inspector "messages" are the neighbour values read at the last vote, since M0 has no message queue.
- "Step vote" was added because one tick usually changes no beliefs.

## M2 · Cutting and healing the network

- The default schedule is: cut at x = 800 at tick 3000, heal at tick 9000.
- A cut takes down every link crossing the line, including rewired long links. Messages on those links are lost.
- West and east are always split at the middle of the world.
- Time to consensus means the first vote at which all 200 committed values are equal.
- Link drop probability is supported, default 0.
- Saved universes and CSV export from the browser are left for M7.
- Fix: each vote now samples 3 random neighbours, as the original design called for. M0 and M1 read all neighbours, which froze the world into small patches and hid the effect of cuts and heals. 0 means read all.

## M3 · Raft and Paxos

- Quorum protocols send real messages over the shortest path of up links; delay is the sum of link latencies. Messages caught by a cut are lost. Gossip still uses its history buffer.
- Quorum is a majority of all 200 agents, or of the current group in split-brain mode.
- Raft: one leader and one log for all laws, and only the latest log entry is kept.
- Paxos: each law has its own numbered rounds. Agents occasionally send what they have learned to a neighbour so healed groups catch up.
- Paxos proposal rate is 0.03 per vote across the whole population, so that rounds usually finish.
- Zealots keep their belief but vote and acknowledge like everyone else.
- Raft election timeouts are spread over a wide window (T to 9T): with 200 agents a narrow one caused repeated split votes and a slow first law.

## M4 · PBFT and liars

- Liars are an exact share of the agents (round(ratio x 200)), picked by a seeded shuffle that draws nothing when the share is 0, so earlier universes are unchanged. Only the PBFT module uses them; the other cosmologies ignore the honest flag.
- PBFT quorum is more than two thirds of the full membership (134 of 200), or of the group in split-brain mode. Like Raft, one entry holds a value for every law, and only the latest entry is kept.
- Primary of view v is agent v mod 200. Honest primaries propose the plurality of fresh belief reports (their own counted double) once reports from a quorum have arrived.
- Liar behaviour: as primary they send two different random proposals to even and odd neighbours; as replicas they vote only for one shared poison value, never for the real one; they stay silent in view changes and checkpoints; their committed value is simply their own belief.
- Primary failure is detected by heartbeat (silence) or by an accepted pre-prepare that does not execute in time. Timeouts double on each attempt, up to 16 times. A replica joins a view change when f + 1 others ask for it and enters the view at a quorum.
- A new primary re-proposes the prepared entry with the highest view among the view-change records, and a replica that prepared a value for a slot refuses a different one in a later view.
- Signatures are idealised: a registry of commit certificates and view-change certificates, written only by honest replicas, lets checkpoint messages move state to replicas that fell behind (for example after a heal). Liars cannot forge entries.
- Result: the breakdown is a cliff, not a slope. With 200 agents every seed commits at 66 liars (33.0%) and none at 67 (33.5%), because the honest agents can no longer make 134. No safety violations in any run. Both halves of a cut freeze if neither has 134 agents, a harsher CAP trade than Raft or Paxos (a 62/38 cut freezes everyone).
- Physics is not frozen during a view change; only commits stop. The design table says physics freezes during a view change, which here follows from commits stopping while the old committed values stay in force.

## M5 · The five laws, observation and fog

- Laws are indexed by `LAW` in config.js. Beliefs for all five laws are drawn at start, so universes differ from M0 to M4 for the same seed. Rift weights are 1 per law.
- gravity_angle: 16 levels of 22.5 degrees, level 0 pulls straight down and levels go clockwise on screen. It is circular: rifts treat level 15 as next to level 0. Gossip median still works on raw level numbers, which is meaningless across the wrap-around; plurality is the default.
- speed_limit: 32 levels from 50 to 2000 units/s, applied after gravity and friction. A ball is clamped as soon as it enters a slower cell.
- persistence: two levels, level 1 means "keeps existing".
- Observation: a field cell is observed if its centre is within 120 units of an observer, computed once because agents do not move. An object is observed if its cell is. The player's viewport is not an observer yet: it would be an input and a rendering concern, and the design lists the observation model as open question 1.
- Superposition: `fog` is the position variance, 0 for a normal object. It starts at 100 units squared, grows 1500 per second and is capped at 90000 (standard deviation 300). The mean keeps moving under the laws. A superposed object does not collide with anything. Collapse draws a Gaussian offset and clamps it into the world; overlaps are then resolved by the normal collision step.
- Which cell's persistence applies: the one containing the mean position.
- Physics has its own seeded stream (`physicsRng`, seed + ":physics") for collapse and kicks. Sharing the vote stream let objects in one half change votes in the other half and broke the cut-isolation test. Both streams are in the state hash, and fog is too.
- Sight overlay and direction arrows are drawing aids only and are not part of the state.

## M6 · Whispers and puzzles

- Whisper: the agent adopts with probability equal to its persuadability, using the vote stream (`world.rng`), and never if it is a zealot. Adopting sets the belief and resets the stable-step counter; the whisper does not touch committed values, so what it does next is entirely the protocol's business. No protocol needed an `onWhisper` hook.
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

## M7 · Research mode, topologies and share links

- Experiments are pure functions in `src/sim/experiments.js`: a grid of conditions, a `run(condition, seed)` that returns one CSV row, and a `summarize(rows)` that returns a chart and a table. The browser worker and the Node script call the same code. Seeds are `${prefix}-1` to `${prefix}-N` and are the same in every condition, so conditions meet the same agents. Experiment worlds have no balls (they cannot affect a vote) and no scheduled events unless the experiment says so.
- Topologies: `knn` (no rewiring), `small-world` (the default, drawing exactly what it always has), `clustered` (four spatial blocks, links stay inside a block plus a 4% chance per agent of one link out) and `islands` (four blocks joined by 3 links between each neighbouring pair, in a ring). The stochastic block model is fixed to four spatial quadrants so that the blocks can be seen on the map.
- E1: consensus means 95% of agents on one committed value, checked on protocol steps, within 12000 ticks. Unanimity of all 200 was tried first and plurality gossip never reached it under 0.5% mutation, so a few agents off the value are allowed. Gossip is split into plurality and median because they behave very differently. Chart and summary use gravity strength; the CSV has all five laws. Finding: plurality gossip never gets there; median gossip does on small-world but not on a lattice, clusters or islands; Raft, Paxos and PBFT do on all four.
- E2: the first version started from random beliefs and showed everything as disordered, because plurality gossip on 32 levels does not coarsen in 6000 ticks, so it said nothing about stability. It now starts from full agreement and measures how much of it survives 2000 ticks after a 2000-tick settling period. Zealots start on the established law, so they act as anchors. Finding: order falls from 1.0 to 0.17 as mutation goes from 0 to 20% with no zealots, and 30% zealots keep it above 0.8 at that rate.
- E3 is the earlier `scripts/liars.js` with the same measurement (nothing new committed in the second half of the run, or two values for one entry), over all five laws and 4500 + 4500 ticks. It reproduces the one-third cliff: 66 liars of 200 commit, 67 do not. `scripts/liars.js` stays as it was.
- E4: the committed law starts neutral and the two halves merely believe different things (friction 5 and 26), with mutation off, so the protocol decides. Setting the committed values by hand first was tried and made Paxos look like it compromised, which was only mutation noise on a state no consensus protocol could have produced. Outcomes: winner (95% on 5 or 26), compromise (95% on another value), stalemate (the two values persist), fragmented. Finding with 5 seeds: plurality gossip always stalemates; median gossip nearly always lets the east win; Raft, Paxos and PBFT give a winner (either side); split-brain Paxos mostly ends in stalemate.
- E5: persistence is off, every agent has persuadability 1 so that only the choice of agent differs, and one agent from a closeness-centrality bucket (hubs: top tenth, middle, periphery: bottom tenth) is whispered every 600 ticks, up to 12 times, until 95% of agents commit it. Raft starts from a 97 to 103 split as in the Swing Vote scenario. Finding: in gossip nothing flips whatever the centrality; Raft needs about three whispers whoever is chosen, because the plurality counts every belief alike; Paxos needs one or two and flips a little sooner from a hub (about 640 ticks against 735 from the periphery in 5 seeds). Centrality matters for speed in the Senate and not at all for the count in the Monarchy.
- Share links: `?u=` holds URL-safe base64 of `{ c: config difference, s: scenario id, i: input log }`. Decoding checks keys, sizes (at most 2000 agents, 500 balls, 5000 inputs) and input shapes and returns null for anything else. Opening a link replays the log by tick, before the tick it was logged at, which is how `replayInput` was already tested. The plain `seed`, `rule`, `cosmology`, `split` and `liars` parameters still work.
- Saved universes are the same encoded text in localStorage under `quorum:universes`. Metrics CSV is the last 600 samples the worker keeps.
- Browser experiments run in `src/research-worker.js`; cancelling terminates it. Charts are drawn on a canvas with the value written on every bar, point and cell, in the Okabe-Ito palette, and each is repeated as a table.
- The player's viewport as an observer is still not implemented (see M5).

## M8 · Rust core, scale and moving agents

- The core (`core/`, Rust, built to `src/sim/quorum_core.wasm`) is a port of the gossip universe only. Raft, Paxos and PBFT stay in JavaScript: the mailbox computes all-pairs routes (n squared entries, 800 MB at 20,000 agents) and PBFT is all-to-all by definition, so they need a different design before they can scale, not just a faster language. The WebAssembly engine is Democracy only, up to 20,000 agents; scenarios, liars and the other cosmologies use the JavaScript engine up to 2,000 agents. The page switches engine on its own (more than 2,000 agents, or moving agents) and says which one runs.
- Parity: the core draws from the random streams in the same order as the JavaScript version, so the same seed and config give the same universe, and a 200-agent world gives the same hashes in the page with either engine. `core/tests/parity.rs` checks eleven cases against hashes written by the JavaScript simulation (`npm run core:reference`), and `test/wasm-core.test.js` checks the compiled `.wasm` itself. Everything the votes depend on matches at every checkpoint. Object floats match exactly too until an object has collapsed out of a fog: Gaussian collapse uses log and cos, and V8's results differ from the pure-Rust `libm` crate in the last bit for about 2% of arguments. Objects never influence votes, so the consensus is unaffected. The Rust version is the portable one: `libm` gives the same bits in every browser, the cross-browser determinism that was expected from WebAssembly.
- Nearest-agent queries (the graph's nearest neighbours, the field's owner per cell) use a spatial hash (`core/src/grid.rs`) with the same (distance, index) order as the JavaScript sort, tested against brute force including exact ties. This replaces the O(n squared) graph build that made 20,000 agents impossible in JavaScript.
- Field cells for large worlds: 25-unit cells are coarser than the 8.5-unit spacing of 20,000 agents, so worlds above 2,000 agents use 10-unit cells (160 by 90) unless the config says otherwise.
- Moving agents are optional, off by default (`agents.speed`, units per second, 40 in the page). Agents take a seeded random walk every protocol step and bounce off walls. Links are social ties and move with the agent; only field ownership and the observed cells are recomputed. Own random stream (`seed:move`), so a world with speed 0 is byte for byte the earlier universe. Positions and that stream join the state hash only when agents move. A cut uses positions at the moment it is made, so after a cut and some movement the two groups are no longer separated by a straight line.
- Interface: one world per wasm instance, `q_*` functions, state exposed as pointers into linear memory (typed-array views, no copying), re-read after every batch of ticks. `WasmWorld` refuses a handle whose world was replaced on the same instance, instead of quietly reading the new one.
- The wasm worker (`src/wasm-worker.js`) speaks the same messages as the JavaScript one. For big worlds it sends the costly derived parts (rifts, metric samples, and with moving agents the positions and field) only when the votes change, which is every sixth tick, and the page keeps the last copy. Rifts travel as one flat Float32Array.
- Drawing at scale: above 5,000 field cells the field is one small image stretched over the world, agents are 5-unit squares drawn one colour at a time (zealots 8 units with a white ring, a shape cue), rifts are thin lines without the glow pass and are drawn once into a layer that is reused until the votes change (so no shimmer). These are the choices that took 20,000 agents from 17 to 42 frames per second; the rift lines were by far the biggest cost.
- Measured in headless Chromium, 2 cores, software rendering, 1x speed: 38 to 48 fps at 20,000 agents, 44 to 47 with moving agents (several runs); the acceptance criterion is 30. Native Rust, no drawing: 0.78 ms per tick (1.67 ms moving). Real graphics hardware should do better, but that is not measured.
- Share links accept up to 20,000 agents and a speed between 0 and 500. Links to big worlds replay inputs by tick exactly like the others.
- The WebAssembly file is committed so that nobody who only wants to run or host Quorum needs Rust. It was built with Rust 1.88; rebuilding with another version changes the file's bytes but not the universes it makes (the parity tests check that).
