use quorum_core::grid::Grid;
use quorum_core::rng::Rng;
use quorum_core::world::{Params, World, LAWS};

fn brute(x: &[f64], y: &[f64], px: f64, py: f64, k: usize, skip: Option<usize>) -> Vec<u32> {
    let mut all: Vec<(f64, u32)> = (0..x.len()).filter(|&i| Some(i) != skip).map(|i| ((x[i] - px).powi(2) + (y[i] - py).powi(2), i as u32)).collect();
    all.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap().then(a.1.cmp(&b.1)));
    all.truncate(k);
    all.into_iter().map(|(_, i)| i).collect()
}

#[test]
fn grid_nearest_is_brute_force_including_ties() {
    for (n, seed) in [(1usize, "a"), (2, "b"), (50, "c"), (700, "d"), (5000, "e")] {
        let mut r = Rng::new(seed);
        // Coordinates on a coarse lattice make many exactly equal distances, which exercises the index tie-break.
        let x: Vec<f64> = (0..n).map(|_| (r.int(160) as f64) * 10.0).collect();
        let y: Vec<f64> = (0..n).map(|_| (r.int(90) as f64) * 10.0).collect();
        let grid = Grid::new(1600.0, 900.0, &x, &y);
        let mut out = Vec::new();
        for q in 0..60 {
            let (px, py) = if q % 2 == 0 { (x[q % n], y[q % n]) } else { (r.range(0.0, 1600.0), r.range(0.0, 900.0)) };
            let skip = if q % 2 == 0 { Some(q % n) } else { None };
            let k = 1 + q % 5;
            grid.nearest(&x, &y, px, py, k, |i| Some(i) != skip, &mut out);
            let got: Vec<u32> = out.iter().map(|&(_, i)| i).collect();
            assert_eq!(got, brute(&x, &y, px, py, k, skip), "n={n} query {q}");
        }
    }
}

#[test]
fn same_seed_same_universe_different_seed_different() {
    let run = |seed: &str| { let mut w = World::new(Params::default(), seed); for _ in 0..1500 { w.tick(); } w.state_hash() };
    assert_eq!(run("s"), run("s"));
    assert_ne!(run("s"), run("t"));
}

#[test]
fn whisper_cooldown_and_validation() {
    let mut w = World::new(Params::default(), "w");
    assert_eq!(w.whisper(999, 0, 0), 0); // no such agent
    assert_eq!(w.whisper(0, 5, 0), 0); // no such law
    assert_eq!(w.whisper(0, 4, 2), 0); // persistence has two levels
    assert!(w.whisper(3, 0, 5) >= 2);
    assert_eq!(w.whisper(4, 0, 5), 1); // cooldown, nothing logged
    assert_eq!(w.inputs.len(), 1);
    for _ in 0..120 { w.tick(); }
    assert!(w.whisper(4, 0, 5) >= 2);
}

#[test]
fn a_cut_splits_groups_and_a_heal_joins_them() {
    let mut w = World::new(Params::default(), "g");
    assert_eq!(w.group_sizes.len(), 1);
    w.cut(800.0);
    assert_eq!(w.group_sizes.len(), 2);
    assert_eq!(w.group_sizes.iter().sum::<u32>(), 200);
    w.heal();
    assert_eq!(w.group_sizes.len(), 1);
}

fn moving(n: usize) -> Params {
    let mut p = Params::default();
    p.n = n;
    p.move_speed = 40.0;
    p.events.clear();
    p
}

#[test]
fn moving_agents_are_deterministic_and_change_the_world() {
    let run = |speed: f64| {
        let mut p = moving(400);
        p.move_speed = speed;
        let mut w = World::new(p, "mv");
        for _ in 0..1200 { w.tick(); }
        w
    };
    let (a, b, still) = (run(40.0), run(40.0), run(0.0));
    assert_eq!(a.state_hash(), b.state_hash());
    assert_ne!(a.state_hash(), still.state_hash());
    assert_ne!(a.x, still.x);
    // The vote stream is not shared with the movement stream, so the first vote of a moving world matches a still one.
    let one = |speed: f64| { let mut p = moving(400); p.move_speed = speed; let mut w = World::new(p, "mv"); w.tick(); w.discrete_hash() };
    assert_eq!(one(40.0), one(0.0));
}

#[test]
fn moving_agents_stay_inside_and_the_field_follows_them() {
    let mut w = World::new(moving(300), "bounds");
    for _ in 0..1800 { w.tick(); }
    assert!(w.x.iter().all(|&v| (0.0..1600.0).contains(&v)));
    assert!(w.y.iter().all(|&v| (0.0..900.0).contains(&v)));
    // Ownership was recomputed from the new positions: every cell belongs to the agent nearest to its centre.
    let f = &w.field;
    for r in (0..f.rows).step_by(5) {
        for c in (0..f.cols).step_by(5) {
            let (px, py) = ((c as f64 + 0.5) * f.cell, (r as f64 + 0.5) * f.cell);
            assert_eq!(f.owner[r * f.cols + c], brute(&w.x, &w.y, px, py, 1, None)[0]);
        }
    }
}

#[test]
fn a_still_world_hashes_the_same_whether_or_not_it_could_move() {
    // move_speed 0 must leave every earlier universe untouched; tests/parity.rs pins that against JavaScript, this pins the flag.
    let mut a = World::new(Params::default(), "z");
    let mut p = Params::default();
    p.move_speed = 0.0;
    let mut b = World::new(p, "z");
    for _ in 0..600 { a.tick(); b.tick(); }
    assert_eq!(a.state_hash(), b.state_hash());
}

#[test]
fn twenty_thousand_agents_build_and_run() {
    let mut p = Params::default();
    p.n = 20_000;
    p.cell = 10.0;
    p.objects = 100;
    let mut w = World::new(p, "scale");
    assert_eq!(w.group_sizes.len(), 1, "a small-world graph of 20,000 should be connected");
    for _ in 0..600 { w.tick(); }
    for l in 0..LAWS { assert_eq!(w.committed[l].len(), 20_000); }
    assert!(w.flips > 0);
    assert!(w.rift_length() > 0.0);
}

#[test]
fn ffi_round_trip() {
    use quorum_core::ffi::*;
    let flat = [1600.0, 900.0, 25.0, 200.0, 0.1, 120.0, 0.02, 1.0, 6.0, 0.1, 0.04, 3.0, 1.0, 3.0, 0.0, 0.0, 6.0, 3.0, 0.005, 5.0, 20.0, 0.0, 0.0];
    let seed = b"quorum-0001";
    unsafe {
        assert_eq!(q_create(flat.as_ptr(), flat.len(), seed.as_ptr(), seed.len()), 0);
        assert_eq!(q_create(flat.as_ptr(), 3, seed.as_ptr(), seed.len()), -1);
        assert_eq!(q_create(flat.as_ptr(), flat.len(), seed.as_ptr(), seed.len()), 0);
        q_tick(100);
        assert_eq!(q_tick_count(), 100);
        let mut direct = World::new(Params::from_slice(&flat).unwrap(), "quorum-0001");
        for _ in 0..100 { direct.tick(); }
        assert_eq!(q_state_hash(), direct.state_hash());
        let committed = std::slice::from_raw_parts(q_committed_ptr(1), q_agent_count() as usize);
        assert_eq!(committed, &direct.committed[1][..]);
        let mut stats = [0.0f64; 5];
        q_law_stats(1, stats.as_mut_ptr());
        assert!(stats[3] >= 1.0 && stats[2] > 0.0 && stats[2] <= 1.0);
        assert!(q_committed_ptr(9).is_null());
    }
}
