# Quorum core (Rust)

A Rust port of the gossip universe, compiled to WebAssembly (`src/sim/quorum_core.wasm`) to run up to 20,000 agents in the browser. It has no dependencies except `libm` (pure-Rust maths, so every browser gets the same bits).

    npm run core:test     # Rust tests, including exact comparison with the JavaScript simulation
    npm run core:wasm     # rebuild src/sim/quorum_core.wasm (needs Rust and: rustup target add wasm32-unknown-unknown)
    cargo run --release --manifest-path core/Cargo.toml --example bench -- 20000 [moving]

- `tests/parity.rs`: eleven universes (all four topologies, median rule, message drop, liars, inputs, cut and heal) must give the same state hash as the JavaScript simulation. Regenerate the reference with `npm run core:reference` after changing the JavaScript simulation.
- `tests/core.rs`: spatial hash against brute force (with ties), determinism, whisper rules, cut and heal, moving agents, a 20,000-agent world, the C interface.
- `test/wasm-core.test.js` (Node, in the main test run) checks the compiled `.wasm` itself against the JavaScript simulation.
- Native speed, 20,000 agents, 100 objects, one core: 0.78 ms per tick, 1.67 ms with moving agents. 60 ticks per second needs 16.7 ms.

## Interface

`src/ffi.rs`, wrapped by `src/sim/wasm.js`. `q_create(params, len, seed, len)` takes the flat array built by `toParams` in `src/sim/wasm-params.js` (23 fixed numbers, then three per scheduled event: tick, 0 = cut or 1 = heal, x). `q_tick(n)` advances; `q_state_hash()` and `q_discrete_hash()` check determinism; state is read through `q_*_ptr()` pointers into linear memory. One world per WebAssembly instance. Take fresh typed-array views after every batch of ticks.

## Limits

Gossip only. Raft, Paxos and PBFT stay in JavaScript (see "Rust core" in docs/decisions.md).
