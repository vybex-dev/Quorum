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
