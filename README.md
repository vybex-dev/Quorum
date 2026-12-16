# Quorum (milestone M6)

A universe where five physical laws are decided by agents voting: gravity strength, friction, gravity direction, speed limit and persistence. You are the Prophet: your only power is to whisper a belief to one agent.

## Run it

1. Install Node.js 20 or newer (the LTS version from nodejs.org).
2. Open a terminal in this folder. There is no `npm install` step.
3. `npm test` should report 86 passing tests (about 50 seconds).
4. `npm start`, then open http://localhost:8000. Stop with Ctrl+C.

Opening index.html by double-clicking does not work: browsers block modules and workers on file:// pages.

## Controls

- Cell colour: law in force there. Dot colour: that agent's belief. White-ringed square: zealot.
- Glowing lines are rifts: thicker and brighter means a bigger difference, summed over all five laws.
- "Show" picks the law drawn on the map and in the charts. Gravity direction is drawn as arrows (level 0 pulls down, then clockwise, 16 steps). Speed limit is 50 to 2000 units/s, so a low-limit region slows every ball that enters it.
- Persistence: where it is off and no observer is within 120 units, a ball dissolves into a growing white fog. It snaps back to one spot, drawn from that fog, as soon as it is watched or the law turns on. "Sight" darkens the cells nobody watches (about 1 agent in 10 is an observer).
- "Levels" prints each belief as a number. Click the world to inspect an agent.
- The network is cut down the middle at tick 3000 and healed at tick 9000 (50 s and 150 s at speed 1). "Cut network" and "Heal" do it on demand. Clicks are not saved in the URL.
- The metrics panel follows the law chosen under "Show". Point at a chart to read old values.
- "Cosmology" picks the protocol. A white diamond marks a Raft leader or a Paxos proposer. "Split-brain" lets each side of a cut form its own majority.
- "Paranoia (PBFT)" needs more than two thirds of all agents to agree. A white diamond marks the current primary. "Liars %" turns that share of agents into Byzantine liars, drawn as red-outlined triangles (shape, not just colour). Liars send different beliefs to different neighbours, vote for a shared poison value, and set their own corner of the world to whatever they believe. Try 30% (the world copes) against 34% (nothing is ever committed again). A 62/38 cut leaves both halves frozen, because neither reaches two thirds.
- `node scripts/compare.js 10` measures the three cosmologies side by side.
- **Whispering.** Click an agent, pick a law and a level in the "Whisper" row of the inspector, press the button. The agent takes it up with probability equal to its persuadability (tick "Dot size = persuadability" to see it; zealots never listen). One whisper every 2 seconds (120 ticks). What happens next is up to the cosmology: in Democracy (gossip) a lone whisper is talked out of it again, in the Senate (Paxos) one persuaded agent can put it to a vote, in Monarchy (Raft) and Paranoia (PBFT) only the plurality of beliefs counts.
- **Scenarios.** The "Scenario" menu has five puzzles: The Lone Prophet, Swing Vote, Frozen Realm, Plurality Rule, Byzantine Invasion. Each states a goal (95% of agents committed to a target value, held for 3 seconds) and a time limit. Score = 1000 less 2 per second, 75 per whisper and 1 per collateral rift cell (rifts on laws other than the target), 0 if you run out of time. The link `?scenario=swing-vote` opens one directly. Cut and Heal are locked in scenarios, except Heal in Frozen Realm.
- Space pauses. While paused, "." steps one tick and "v" steps one vote.
- The seed, rule, cosmology and liar share are in the URL, so a link recreates the starting universe (kicks are not in the URL).

## Experiments

`node scripts/run.js 20 > results.csv` runs 20 seeds per voting rule without graphics.

`node scripts/liars.js 5 > liars.csv` is experiment E3: it grows the liar count under PBFT and records whether the world still commits. With 200 agents it keeps working with 66 liars (33%) and stops completely at 67.

## Publish free on GitHub Pages

1. Create an empty public repository named `quorum` on github.com.
2. In this folder:

       git init -b main
       git add .
       git commit -m "Quorum M0"
       git remote add origin https://github.com/YOUR-USERNAME/quorum.git
       git push -u origin main

3. In the repository: Settings, Pages, "Deploy from a branch", branch `main`, folder `/ (root)`, Save.
4. After a minute or two the site is at https://YOUR-USERNAME.github.io/quorum/

## Layout

- `src/sim/` simulation, no rendering code
- `src/worker.js` runs the simulation off the main thread
- `src/ui/` drawing and controls
- `test/`, `scripts/`, `docs/decisions.md`
