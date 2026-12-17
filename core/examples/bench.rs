// Native speed check at scale: cargo run --release --example bench -- 20000 [moving]
use quorum_core::world::{Params, World};
use std::time::Instant;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n: usize = a.get(1).map_or(20000, |s| s.parse().unwrap());
    let moving = a.get(2).map_or(false, |s| s == "moving");
    let mut p = Params::default();
    p.n = n;
    p.objects = 100;
    p.cell = if n > 2000 { 10.0 } else { 25.0 };
    if moving { p.move_speed = 20.0; }
    let t = Instant::now();
    let mut w = World::new(p, "bench");
    println!("build {} agents: {:?}", n, t.elapsed());
    let t = Instant::now();
    let ticks = 1200;
    for _ in 0..ticks { w.tick(); }
    let per = t.elapsed().as_secs_f64() / ticks as f64;
    println!("{:.3} ms per tick, {:.0} ticks/s (60 needed for 1x), hash {:08x}", per * 1000.0, 1.0 / per, w.state_hash());
    println!("worst-case tick (protocol step + move): see average above; rift length {}", w.rift_length());
}
