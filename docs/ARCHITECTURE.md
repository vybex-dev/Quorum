# Architecture: how the code fits together

Read [CONCEPTS.md](CONCEPTS.md) first if words like *belief*, *committed* or *cosmology* are new. This page is the map of the code.

## The big picture

Quorum is a static website. There is no server and no build step. The browser loads `index.html`, which starts the page code (`src/ui/`). The page never runs the simulation itself. It starts a **Web Worker** that does, and the two talk by messages.

```
                         ┌──────────────────────────────  the browser  ──────────────────────────────┐
                         │                                                                            │
   you click, type  ───► │  PAGE (main thread)                       WORKER (separate thread)         │
                         │  src/ui/                                  src/workers/                     │
                         │                                                                            │
                         │  controls.js ─── 'whisper','cut',... ───► sim-js.worker.js                 │
                         │                                              │  owns the world              │
                         │                                              ▼                              │
                         │                                           src/sim/  (pure logic)            │
                         │                                           createWorld, tickWorld, ...       │
                         │                                              │                              │
                         │  messages.js ◄────── 'init', 'frame' ────────┘                              │
                         │      │ copies into state.js                                                 │
                         │      ▼                                                                      │
                         │  render.js draws the map, panels.js writes the text, charts.js the charts   │
                         └────────────────────────────────────────────────────────────────────────────┘

   For big worlds the page starts sim-wasm.worker.js instead: same messages, but the world lives in
   Rust compiled to WebAssembly (core/ → src/sim/quorum_core.wasm).
```

Two rules keep this simple:

1. **`src/sim/` knows nothing about the screen or the clock.** The same code runs in browser workers, in Node tests and in the command-line scripts.
2. **The page only draws and sends messages.** It never reads or changes a world directly.

## The folders

```
index.html                 the page's HTML (ids are what the UI code looks up)
vercel.json                tells Vercel to serve .wasm correctly
package.json               scripts only; there are no dependencies

src/
  sim/                     THE SIMULATION
    config.js                the knobs, the five laws, makeConfig()
    world.js                 createWorld, tickWorld, and the player's powers (kick, cut, heal, whisper)
    rng.js                   seeded random numbers (never Math.random)
    graph.js                 network topologies, cutting and healing links, finding groups
    field.js                 the map grid: which agent rules which cell, which cells are watched
    physics.js               the balls, and the persistence "fog"
    network.js               message passing for Raft/Paxos/PBFT (shortest paths, delays, loss in a cut)
    protocols/               THE FOUR COSMOLOGIES, one file each
      index.js                 the registry, and the shape every protocol must have
      gossip.js raft.js paxos.js pbft.js     the protocols
      common.js                helpers they share (quorum size, mutation, "apply a decision")
    metrics.js               statistics, the state hash, the rows behind the charts
    rifts.js                 finds the boundaries between regions that disagree
    inspect.js               builds the inspector's description of one agent
    scenarios.js             the five puzzles: setup, goal, score
    experiments.js           research mode: E1 to E5
    share.js                 encodes/decodes share links and saved universes
    csv.js                   CSV text and the fingerprint of a CSV
    wasm.js, wasm-params.js  loads and talks to the Rust core
    quorum_core.wasm         the compiled Rust core (committed, so Rust is optional)

  workers/                 WEB WORKERS (run the simulation off the main thread)
    sim-js.worker.js         the JavaScript engine. The list of messages is documented at its top.
    sim-wasm.worker.js       the Rust engine. Same messages.
    research.worker.js       runs one research experiment in the background

  ui/                      THE PAGE
    main.js                  start-up and the draw loop (read this first)
    state.js                 the shared state object
    engine.js                creates workers, picks JS or Rust, sends messages
    messages.js              handles messages coming back from the worker
    universe.js              start / restart a universe, puzzles, share links
    controls.js              buttons, keyboard, map clicks
    panels.js                inspector, puzzle panel, legend, whisper box
    share.js                 "Share and save" panel
    research.js              the research panel (runs experiments, draws results)
    render.js                draws the map
    charts.js                draws the small charts
    laws.js, dom.js          names of the laws; the $(id) helper
    styles.css               all the styling

core/                      THE RUST CORE (Democracy only, up to 20,000 agents). See core/README.md
test/                      Node tests, named after what they test
scripts/                   command-line tools (dev server, experiments, WebAssembly build)
docs/                      documentation
```

## Life of a tick

`tickWorld(world)` in `src/sim/world.js` is the heart of the project. In order:

1. **Scheduled events.** If the config says "cut at tick 3000", it happens now.
2. **A vote**, if the tick is a multiple of 6: `world.protocol.step(world)`. This is where agents talk and decide. *Which* function runs depends on the cosmology.
3. **Physics**: `stepPhysics(world)` moves the balls according to the laws now in force.
4. `world.tick++`.

The worker calls this in a loop, as many times as the speed setting asks, and then sends one `frame` message to the page.

## Life of a click

You click an agent on the map:

1. `controls.js` works out which agent rules that spot and sends `{ type: 'select', agent }`.
2. The worker remembers the selection, and every following `frame` includes `inspected: inspectAgent(world, agent)`.
3. `messages.js` stores the frame; `panels.js` (`showInspector`) fills the inspector tables.

You press **Whisper**: `controls.js` sends `{ type: 'whisper', agent, law, level }`, the worker calls `whisper()` from `world.js`, which logs the input and may change the agent's belief. The next frame shows the result in the whisper box.

## The messages between page and worker

Documented at the top of `src/workers/sim-js.worker.js`. In short:

| Page sends | Meaning |
|---|---|
| `init`, `scenario` | Start a free-play universe / a puzzle |
| `pause`, `speed`, `step`, `vote` | Playback |
| `select` | Inspect an agent |
| `whisper`, `cut`, `heal`, `kick` | The player's powers |
| `inputs`, `csv` | Ask for the action log (share links) / the metrics file |

| Worker sends | Meaning |
|---|---|
| `init` | Static facts about the universe (once) |
| `frame` | Everything that changes (many times a second) |
| `inputs`, `csv` | The answers |

## The Rust core

Democracy (gossip) is implemented **twice**: in JavaScript (`src/sim/`) and in Rust (`core/`). The Rust version exists purely for scale (20,000 agents). The project guarantees the two give the *same universe* for the same seed, and checks it with hash comparisons:

- `core/tests/parity.rs` compares Rust with hashes written by the JavaScript simulation (`core/tests/reference.txt`).
- `test/wasm-core.test.js` runs the compiled `.wasm` in Node and compares it with the JavaScript simulation.

If you change gossip behaviour in JavaScript, you **must** change the Rust to match and run `npm run core:reference`, `npm run core:test`, `npm run core:wasm`. Details in [core/README.md](../core/README.md).

## How do I...

| I want to... | Change |
|---|---|
| Add a **puzzle** | Add an object to the `scenarios` array in `src/sim/scenarios.js` (id, title, cosmology, brief, goal, hint, target, seconds, config, setup). It appears in the Puzzles menu by itself. |
| Add a **research experiment** | Write `{ id, title, question, seeds, cells(), run(cell, seed), summarize(rows) }` in `src/sim/experiments.js` (copy `E3`, the smallest) and add it to `experiments`. The Research panel and `npm run research` pick it up. |
| Add a **cosmology** | New file in `src/sim/protocols/` with the same shape as `raft.js`; register it in `protocols/index.js`; add an `<option>` to `#cosmology` in `index.html`. |
| Change a protocol's **behaviour** | The one file in `src/sim/protocols/`. Run `npm test`. |
| Add a **law** | `LAWS` and `defaultConfig.laws` in `config.js`; its names in `ui/laws.js`; how it affects balls in `physics.js`; one more weight in `rifts.weights`. The Rust core assumes exactly five laws and would need updating too. |
| Change **what is drawn** on the map | `src/ui/render.js` |
| Change **text or buttons** | `index.html` (structure), `src/ui/styles.css` (looks), `src/ui/panels.js` (text filled in by code) |
| Change what the **charts** show | the `CHARTS` list in `src/ui/charts.js`, and `sample()` in `src/sim/metrics.js` |
| Change the **defaults** | `defaultConfig` in `src/sim/config.js` |

## Tests

`npm test` runs every file in `test/` with Node's built-in runner (about 2.5 minutes, because some tests simulate many thousands of ticks). Files are named for what they cover:

| File | Covers |
|---|---|
| `gossip-basics` | the random generator, voting rules, zealots, replaying an input log |
| `rifts-and-inspector` | rift detection; the inspector shows the truth |
| `partition-and-heal` | cuts and heals isolate and reconnect the two sides |
| `raft-and-paxos` | leader uniqueness, split-brain, safety of Raft and Paxos |
| `pbft-and-liars` | the one-third cliff, view changes, safety under liars |
| `laws-and-physics` | the five laws, speed limits, fog, observation |
| `whispers-and-scenarios` | whisper rules, cooldown, puzzle goals and scores |
| `sharing-and-experiments` | share links, CSV, topologies, experiments E1 to E5 |
| `wasm-core` | the compiled Rust core against the JavaScript simulation |

Rust tests: `npm run core:test`.

## Ground rules worth knowing

- **Never use `Math.random()` or the clock inside `src/sim/`.** That would break determinism, and the hash tests would fail.
- **Derived data stays out of the state hash.** Rifts and chart samples are computed *from* the state and are not part of it.
- **Protocols share the world's random stream** (`world.rng`). Changing how many random numbers a protocol draws changes every universe that uses it. For Democracy the Rust parity tests will fail until the core is updated to match.
