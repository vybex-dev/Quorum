// Builds the Rust core to WebAssembly and copies it to src/sim/quorum_core.wasm, where the page loads it from.
// Needs Rust (https://rustup.rs) and its wasm target:  rustup target add wasm32-unknown-unknown
// The built file is committed, so people who only want to run or host Quorum never need Rust.
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';

const manifest = 'core/Cargo.toml';
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--manifest-path', manifest], { stdio: 'inherit' });
copyFileSync('core/target/wasm32-unknown-unknown/release/quorum_core.wasm', 'src/sim/quorum_core.wasm');
console.log('wrote src/sim/quorum_core.wasm');
