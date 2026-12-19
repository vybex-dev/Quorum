# Roadmap: taking Quorum to the next level

Quorum already has something rare: a **deterministic** simulation of four real consensus ideas, with **replayable links**, **puzzles** and a **reproducible research mode**. The engine is ahead of the product around it. Most of what follows is about letting people *discover* what you have built, not about adding more simulation.

The three directions below are not equal. Do them roughly in order, and stop to look at who is using it before starting the next.

## 1. Make the first five minutes great (teach it)

Today a newcomer sees a map, five tabs, a side column of panels and a dozen controls. The ideas are brilliant, but nothing tells them *what to do first*.

- **A guided first run.** Three short steps with the page highlighting the control: "These dots are voters. Press **Cut network**. See the line? Two halves now disagree." Finish by sending them to a puzzle. This is probably the single highest-value change.
- **A "what just happened?" log.** The metrics already know when a leader was elected, a view change happened, a group lost its quorum or a rift appeared. Turn those into sentences in a small running feed: *"The west half has 87 agents. It needs 101. Its physics is frozen."* This makes Raft, Paxos and PBFT understandable to someone who has never heard of them.
- **Cosmology cards.** One screen per cosmology: the real-world idea in two sentences, the thing to try, and the thing to watch for (the one-third cliff is a great one).
- **A real landing experience.** A shareable preview image, a 20-second recording on the README, a one-line description that says what to *do*.
- **Phone support.** Check the page on a phone. A one-column layout for narrow screens already exists in the CSS, and map clicks work as taps; verify both on a real phone and fix what is cramped.

## 2. Make it sticky and shareable (play it)

Determinism gives you something most browser games would love: **cheat-proof scores.**

- **A daily puzzle.** One fixed seed per day, the same for everyone. Players share a result like *"Swing Vote, 3 whispers, 812 points"*.
- **Verified leaderboards.** A share link is already `config + log of actions`. A tiny serverless function can re-run that log with the *same* `src/sim/` code in Node and recompute the score. Nobody can fake a result, and you need no game server.
- **More puzzles, with a difficulty curve.** Five is a demo. Ten to fifteen, ordered from "one whisper" to "plan three moves", with a *par* score for each. Include the missing kind noted in `decisions.md`: a gossip puzzle (today a lone whisper is always talked out of it, so gossip needs a world at a tipping point).
- **A puzzle editor.** Let players set up a world and a goal, and share it as a link. The data format already exists.
- **Discoveries.** Small achievements for finding the interesting phenomena: *break Paranoia at exactly 34% liars*, *get a compromise after a cut*, *freeze both halves*.

## 3. Make it credible (research it)

Research mode is rare in a project like this. Turn it into something people can cite.

- **A written findings page** (or blog post): the one-third cliff, why plurality gossip never settles, how Monarchy ignores centrality while the Senate rewards it. Every figure gets a "run this yourself" link that is already supported (`?experiment=E3&seeds=3`).
- **State plainly how simplified each protocol is.** Raft here has one leader and keeps only the latest entry; Paxos is single-decree per law; PBFT's signatures are idealised. That is fine for a teaching tool, and saying so makes the results *more* trustworthy.
- **New experiments that real systems care about.** The simulator has partitions and liars but no **crash and recovery** of individual agents, no **slow nodes** and no **message-loss sweeps** (drop probability exists in the config but no experiment varies it). Each of these is one new entry in `experiments.js`.
- **Publish the dataset.** The CSVs are small and fingerprinted. A `results/` folder with a README is enough.

## 4. Engineering (do alongside, not instead)

None of this is urgent, but each item removes a future headache.

| Item | Why | Effort |
|---|---|---|
| **Run tests automatically** (`.github/workflows/ci.yml` is included in this cleanup) | Catches mistakes on every push | Done |
| **Split fast and slow tests** | `npm test` takes about 2.5 minutes. A `test:quick` for everyday work would keep the loop tight | Small |
| **Browser end-to-end test** | The UI had no automated test. A short Playwright script (start, inspect, whisper, share link, puzzle, Rust engine) is the best insurance for UI refactors. It can live in a `devDependencies`-only folder so the runtime stays dependency-free | Medium |
| **Type checking without a build step** | Add `// @ts-check` and JSDoc types to `src/sim/` gradually. Editors then catch typos in the world object and in worker messages, and you keep the "no build" simplicity | Medium |
| **Scale the quorum protocols** | Raft, Paxos and PBFT stop at 2,000 agents because `network.js` stores a distance for every pair of agents (n²). Replacing it with neighbour-by-neighbour relaying would let Raft and Paxos reach the Rust core. PBFT is all-to-all by definition, so it would stay small | Large |
| **One engine instead of two** | Democracy exists in both JavaScript and Rust, kept honest by parity tests. Long term, making Rust (compiled to WebAssembly, which also runs in Node) the only engine removes that duplication. Only worth it if you port the other protocols too | Large |
| **Accessibility pass** | Colour-blind-safe palettes and shape cues are already there; add keyboard-only inspection and screen-reader summaries of the "what happened" log | Medium |

## What I would do next, in order

1. The **guided first run** and the **what-happened log** (section 1).
2. The **daily puzzle** with **verified scores** (section 2), because replay makes it nearly free.
3. A **findings page** (section 3) to give the project something to be known for.

Everything else can wait until real people have used it.

## A question that decides the order

Who is Quorum *for*? **Students and teachers** (lean on section 1 and the findings), **players** (lean on section 2), or **engineers and researchers** (lean on sections 3 and 4)? The simulation serves all three, but the first month of effort should serve one.
