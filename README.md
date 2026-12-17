# Quorum (milestone M8)

A universe where five physical laws are decided by agents voting: gravity strength, friction, gravity direction, speed limit and persistence. You are the Prophet: your only power is to whisper a belief to one agent.

## Run it

1. Install Node.js 20 or newer (the LTS version from nodejs.org).
2. Open a terminal in this folder. There is no `npm install` step.
3. `npm test` should report 108 passing tests (about 90 seconds).
4. `npm start`, then open http://localhost:8000. Stop with Ctrl+C.

Opening index.html by double-clicking does not work: browsers block modules and workers on file:// pages.

## Scale (M8)

Set "Agents" up to 20,000, or tick "Moving agents". Above 2,000 agents, or with moving agents, the simulation runs in a Rust core compiled to WebAssembly (`core/`, built file `src/sim/quorum_core.wasm`, already included). That engine runs Democracy (gossip) only: Monarchy, Paranoia and Senate send real messages between all pairs of agents and stay in JavaScript, up to 2,000 agents. Scenarios are JavaScript too. The page says which engine is running ("Engine: ..." under the world).

- With 200 agents the Rust core produces the same universe as the JavaScript one (same hashes). `?engine=wasm` forces it.
- At 20,000 agents the dots become small squares (zealots larger, white-ringed), the field is drawn as an image and rifts as thin lines.
- Moving agents take a seeded random walk (40 units per second); their links are social ties and go with them; the law at a point is still the nearest agent's.
- Measured in headless Chromium on a 2-core machine with software rendering: 38 to 48 fps at 20,000 agents, 44 to 47 with moving agents (target: 30). Real graphics hardware should do better.
- To rebuild the WebAssembly file after changing `core/`: install Rust, `rustup target add wasm32-unknown-unknown`, then `npm run core:wasm`. `npm run core:test` runs the Rust tests, which compare the core with the JavaScript simulation.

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
- **Sharing.** "Copy link" makes a link to this universe: the config (as a difference from the defaults) plus everything you did in it, whispers, kicks, cuts and heals. Opening the link replays it tick for tick. "Save" keeps the same thing in this browser under a name; "Load" and "Delete" manage the list. "Download metrics CSV" writes the live metrics (the last 5 minutes, one row per half second).
- The seed, rule, cosmology and liar share are also in the plain URL, so a link recreates the starting universe.

## Research mode

Open "Research mode" under the world, pick an experiment, choose a number of seeds and press Run. It runs in its own worker, so the page stays usable, then draws a chart (the numbers are on the chart and in a table underneath) and offers the CSV. "Copy link to this run" gives a link that sets up and runs exactly that experiment when opened, for example `?experiment=E3&seeds=3&prefix=q`. The same experiment, seed count and prefix give the same CSV on any machine, and the fingerprint shown under the table lets you check.

| | Question | Default seeds |
|---|---|---|
| E1 | How long until 95% of agents agree, by topology (knn, small-world, clustered, islands) and cosmology? | 3 |
| E2 | How much mutation can an agreed gossip universe take, and how much do zealots help? A phase diagram. | 3 |
| E3 | How many liars can Paranoia take? Theory says a third: 66 of 200 works, 67 stops. | 3 |
| E4 | After a cut and a heal, does one side win, do they compromise, or does the rift stay? | 5 |
| E5 | How many whispers flip a law, as a function of how well connected the whispered agents are? | 5 |

The same experiments run from a terminal, with no graphics:

    npm run research -- --list
    npm run research -- E3 --seeds 5 > e3.csv
    npm run research -- all --seeds 3 --dir results

`node scripts/run.js 20 > results.csv`, `scripts/compare.js` and `scripts/liars.js` from earlier milestones still work.

## Publish free on Vercel

Quorum is a static site: there is nothing to build and no server.

1. Put the folder in a GitHub repository (the steps under GitHub Pages below, up to `git push`).
2. On vercel.com, sign in with GitHub, "Add New", "Project", pick the repository.
3. Framework Preset: Other. Leave Build Command and Install Command empty. Output Directory: `.` (a dot). Press Deploy.
4. The site is at `https://YOUR-PROJECT.vercel.app`. Every `git push` redeploys it.

Without GitHub: `npx vercel --prod` in this folder, answering the prompts the same way. `vercel.json` already makes sure `.wasm` files are served correctly.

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
