# Quorum (milestone M3)

A universe where gravity and friction are decided by agents voting.

## Run it

1. Install Node.js 20 or newer (the LTS version from nodejs.org).
2. Open a terminal in this folder. There is no `npm install` step.
3. `npm test` should report 17 passing tests.
4. `npm start`, then open http://localhost:8000. Stop with Ctrl+C.

Opening index.html by double-clicking does not work: browsers block modules and workers on file:// pages.

## Controls

- Cell colour: law in force there. Dot colour: that agent's belief. White-ringed square: zealot.
- Glowing lines are rifts: thicker and brighter means a bigger difference, over both laws.
- "Levels" prints each belief as a number. Click the world to inspect an agent.
- The network is cut down the middle at tick 3000 and healed at tick 9000 (50 s and 150 s at speed 1). "Cut network" and "Heal" do it on demand. Clicks are not saved in the URL.
- The metrics panel follows the law chosen under "Show". Point at a chart to read old values.
- "Cosmology" picks the protocol. A white diamond marks a Raft leader or a Paxos proposer. "Split-brain" lets each side of a cut form its own majority.
- `node scripts/compare.js 10` measures the three cosmologies side by side.
- Space pauses. While paused, "." steps one tick and "v" steps one vote.
- The seed and rule are in the URL, so a link recreates the starting universe (kicks are not in the URL).

## Experiments

`node scripts/run.js 20 > results.csv` runs 20 seeds per voting rule without graphics.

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
