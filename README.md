# Quorum

**A universe where the laws of physics are decided by vote.**

Two hundred agents each hold an opinion about how physics should work: how strong gravity is, which way it points, how much friction there is, how fast things may move, and whether unobserved things keep existing. They talk to their neighbours and vote. Whatever a region settles on becomes the law there, and balls bouncing through the map obey it.

You are the **Prophet**. Your only power is to whisper a belief to one agent. What happens next depends on *how the agents agree*, and Quorum lets you swap that mechanism (the "cosmology") between four real distributed-consensus ideas:

| Cosmology | Idea behind it | What you will see |
|---|---|---|
| **Democracy** | Gossip: copy your neighbours | Beautiful, but a lone whisper is talked out of again |
| **Monarchy** | Raft: an elected leader decides | One agent's belief barely matters; the plurality rules |
| **Senate** | Paxos: proposals need a majority | One persuaded agent can put a law to a vote |
| **Paranoia** | PBFT: survives liars, needs ⅔ | 30% liars: fine. 34% liars: nothing is ever decided again |

Cut the network in half and heal it, add liars, and watch reality argue with itself.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer. There is **no `npm install`**: the project has no dependencies.

```
npm start          # then open http://localhost:8000
npm test           # 108 tests, about 2.5 minutes
```

Opening `index.html` by double-clicking does not work: browsers block modules and workers on `file://` pages.

## Try this first

1. Press **Cut network** and watch a glowing *rift* appear where the two halves disagree. Press **Heal**.
2. Click any dot to meet that agent. Pick a law and level, and **Whisper** it.
3. Open **Puzzles**, choose *The Lone Prophet*, and try to flip gravity with as few whispers as possible.
4. Open **Shape the universe**, pick *Paranoia*, and raise **Liars %** from 30 to 34.

## Where to go next

| I want to... | Read |
|---|---|
| understand the ideas (agents, beliefs, laws, cosmologies, rifts) | [docs/CONCEPTS.md](docs/CONCEPTS.md) |
| understand the code and find where to change something | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| know why something was built the way it was | [docs/decisions.md](docs/decisions.md) |
| publish it on the web for free | [docs/DEPLOY.md](docs/DEPLOY.md) |
| see where the project could go | [docs/ROADMAP.md](docs/ROADMAP.md) |
| work on the Rust/WebAssembly core | [core/README.md](core/README.md) |

## What is in the box

```
index.html     the page (HTML only; styles are in src/ui/styles.css)
src/sim/       the simulation: pure logic, no screen and no clock
src/workers/   web workers that run the simulation off the main thread
src/ui/        everything on the page: map, panels, controls
core/          a Rust version of Democracy, compiled to WebAssembly for up to 20,000 agents
test/          the Node test suite          scripts/   command-line tools
docs/          the documentation
```

## Features at a glance

- **Four cosmologies**, five laws, up to 2,000 agents in JavaScript and **20,000 agents** in the Rust/WebAssembly engine (Democracy only; the page picks the engine for you).
- **Five puzzles** with a goal, a time limit and a score. `?scenario=swing-vote` opens one directly.
- **Share links and saved universes.** A link holds the settings *and everything you did*, and replays it tick for tick on any machine.
- **Research mode** runs five experiments (E1 to E5) in the browser or from a terminal, and gives the same CSV on every machine (check the fingerprint).
- **Fully deterministic**: the same seed and settings always give the same universe. All randomness is seeded.

## Command line

```
npm run research -- --list                   # the five experiments
npm run research -- E3 --seeds 5 > e3.csv    # one experiment as CSV
npm run research -- all --seeds 3 --dir results
node scripts/compare.js 10                   # the cosmologies side by side
npm run core:test                            # Rust tests (needs Rust)
npm run core:wasm                            # rebuild the WebAssembly file (needs Rust)
```

### The five experiments

| | Question | Default seeds |
|---|---|---|
| E1 | How long until 95% of agents agree, by network shape and cosmology? | 3 |
| E2 | How much random mutation can an agreed Democracy take, and how much do zealots help? | 3 |
| E3 | How many liars can Paranoia take? (Theory: a third. 66 of 200 works, 67 stops.) | 3 |
| E4 | After a cut and a heal, does one side win, do they compromise, or does the rift stay? | 5 |
| E5 | How many whispers flip a law, depending on how well connected the whispered agents are? | 5 |

## Keyboard

`Space` pauses. While paused: `.` steps one tick, `v` steps one vote. `Esc` closes the inspector.
