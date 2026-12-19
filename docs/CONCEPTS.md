# Concepts: what is happening on the screen

This page explains the *ideas* in Quorum, in plain words, with no code. If you want to find things in the code, read [ARCHITECTURE.md](ARCHITECTURE.md) afterwards.

## The one-paragraph version

There are 200 **agents** scattered over a map. Each agent has a **belief** about each of five **laws** of physics. Agents influence each other through a network and **vote**. When an agent is sure enough, it **commits** to a value. The law in force at any point of the map is whatever the *nearest agent* has committed. Balls roll around the map and obey those laws. Where neighbouring regions have committed to different values, a glowing **rift** appears. The *way* agents agree is called the **cosmology**, and changing it changes the whole character of the universe.

## The cast

**Agent.** A dot on the map. It has a position, a belief and a committed value for every law, and three personality traits:

| Trait | Meaning | On screen |
|---|---|---|
| **Persuadability** (0 to 1) | How easily it changes its mind. Also the chance that it accepts your whisper. | Dot size (tick "Dot size shows open-mindedness") |
| **Zealot** (2% of agents) | Never changes its belief, ever. An anchor for its law. | White-ringed square |
| **Observer** (about 10%) | Watches the area around it (120 units). Matters for the persistence law. | "Unwatched areas" overlay darkens what nobody sees |
| **Liar** (you choose the %) | Only in Paranoia. Tells different neighbours different things and votes for a poison value. | Red-outlined triangle |

**Law and level.** There are five laws. Each has a fixed number of discrete **levels**; agents vote on *levels*, and the physics turns a level into a real number.

| Law | Levels | What it does to the balls |
|---|---|---|
| Gravity strength | 32 | How hard they fall |
| Friction | 32 | How quickly they slow down |
| Gravity direction | 16 (22.5° apart, wraps around) | Which way is "down" |
| Speed limit | 32 (50 to 2000 units/s) | The top speed in that region |
| Persistence | 2 (off / on) | Whether unobserved balls keep existing (see below) |

**Belief vs committed.** This is the most important distinction in the whole project.

- A **belief** is what an agent currently *thinks*. It changes often.
- A **committed** value is what the agent has *acted on*. This is the actual law. It only changes once the agent's protocol says the decision is final.

A whisper changes a *belief*. Whether it ever becomes a *committed* value (a law) is entirely up to the cosmology. That gap is where the interesting behaviour lives.

**The map (the field).** The map is a grid of small cells. Each cell obeys its **nearest agent**, so the committed values of that agent are the laws in force in that cell. The colour of the map is the law you picked under "Show" (the tabs above the map).

**Rifts.** A rift is a boundary between two cells whose agents committed *different* values. Brighter and thicker means a bigger difference, summed over all five laws.

**Balls.** Balls obey the law where they are. They never influence votes; they exist so you can *see* the laws.

**Persistence and fog.** Where persistence is off and no observer is within 120 units, a ball stops being in one place: it dissolves into a growing white fog of possible positions. The moment it is watched (or the law flips back on) it snaps to one position drawn from the fog.

## Time

- A **tick** is 1/60 of a second at speed 1. The physics advances every tick.
- A **vote** (or "protocol step") happens every 6 ticks, so ten times a second at speed 1. This is when agents talk and decide.
- Tick 3000 is 50 s, tick 9000 is 150 s. By default the network is **cut** down the middle at tick 3000 and **healed** at tick 9000. You can do both yourself with the buttons.

## The network

Agents are not all connected. Each is linked to roughly six near neighbours, and about one link in ten goes somewhere random (a "small world"). Links have a delay of one to three votes. Other shapes exist for experiments: `knn` (a plain lattice), `clustered`, and `islands`.

**Cut** takes down every link crossing a vertical line. Each side then becomes its own **group** and can only talk to itself. **Heal** puts all links back.

## The four cosmologies

How do 200 agents who do not trust a central authority agree on one answer? There is no single right way, and these four are classic answers.

### Democracy (gossip)

Every vote, an agent glances at a few neighbours and adopts the most common belief among them and itself (*plurality*), or the middle value (*median*). If its belief stays unchanged for five votes, it commits. No leaders, no messages.

*What to notice:* it forms regions, and the rifts between regions can last forever. A lone whisper is outvoted and forgotten within a few votes. It is also the only cosmology the fast Rust engine runs, so it is the one that reaches 20,000 agents.

### Monarchy (Raft)

Agents elect a **leader**. The leader gathers beliefs, decides the plurality (counting its own belief twice) and announces the law. Everyone follows. If the leader goes silent, a new election happens. *Raft* is a real algorithm; this is a simplified version in which one entry carries all five laws.

*What to notice:* your whisper only matters as one vote among 200. Winning needs a majority of beliefs, not a clever target. When the network is cut, only the side that still has a majority can decide anything.

### Senate (Paxos)

Any agent can **propose** a value for a law, and the proposal becomes law if a **majority of all agents** accept it. Each law has its own numbered rounds.

*What to notice:* a single persuaded agent can start a vote, and the others tend to go along with it. That makes the Senate the easiest cosmology for a lone Prophet. "Split-brain" lets each side of a cut form its own majority, which is how real systems get into trouble after a partition.

### Paranoia (PBFT)

*Practical Byzantine Fault Tolerance.* It assumes some agents are **liars** who will send conflicting messages. A decision needs **more than two thirds** of all agents (134 of 200) to agree, and a rotating "primary" proposes values. If the primary is a liar or silent, the agents vote to replace it.

*What to notice:* it is a cliff, not a slope. With 200 agents it works with 66 liars (33%) and stops completely with 67 (33.5%), because the honest agents can no longer reach 134. A 62/38 cut freezes *both* halves, because neither reaches two thirds. (Safety is never violated: the world refuses to decide rather than decide wrongly.)

## The Prophet (you)

Your only power is to **whisper** a belief to one agent: pick the agent (click it), a law and a level.

- The agent accepts with probability equal to its persuadability. Zealots never listen.
- You can whisper once every 2 seconds (120 ticks).
- You also have three "architect" actions: **cut**, **heal** and **kick the balls** into the air.

## Puzzles

A puzzle fixes a universe, a cosmology, a goal and a time limit. The goal is always: **95% of the eligible agents committed to a target level, held for 3 seconds.**

`score = 1000 − 2 per second − 75 per whisper − 1 per collateral rift cell`, never below 0, and 0 if time runs out. *Collateral* means rifts you caused on laws other than the target. The five puzzles are *The Lone Prophet*, *Swing Vote*, *Frozen Realm*, *Plurality Rule* and *Byzantine Invasion*.

## Determinism: why links can replay your game

Everything random in the simulation comes from a **seeded** random number generator, and nothing reads the clock. So the same **seed** + the same **settings** + the same **log of your actions** gives exactly the same universe, tick for tick, on any machine. That is why:

- a **share link** only needs to hold the settings and your actions;
- the **state hash** shown at the bottom of the page can prove two runs are identical;
- **research experiments** produce the same CSV everywhere (their fingerprint checks it);
- the Rust engine can be tested by comparing its hashes with the JavaScript one.

## Glossary

| Term | Meaning |
|---|---|
| Agent | One voter, drawn as a dot |
| Belief | What an agent currently thinks a law should be |
| Committed | What an agent has acted on; the law in force at its spot |
| Law / level | A physical rule / one of its discrete values |
| Field | The grid of map cells, each ruled by its nearest agent |
| Rift | A boundary where neighbouring cells committed different values |
| Cosmology | The protocol agents use to agree (Democracy, Monarchy, Senate, Paranoia) |
| Tick / vote | 1/60 s of physics / one round of agents talking (every 6 ticks) |
| Quorum | The number of agents that must agree (a majority, or two thirds in Paranoia) |
| Group | A set of agents that can still reach each other (the world has two after a cut) |
| Split-brain | Each group forms its own quorum, so each side keeps deciding |
| Zealot / observer / liar | An agent that never changes / watches its surroundings / lies |
| Whisper | The Prophet's power: plant a belief in one agent |
| Seed | The text that fixes all randomness; same seed, same universe |
| State hash | A short fingerprint of the entire state, to check two runs are identical |
