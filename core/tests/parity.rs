// The Rust core must reproduce the JavaScript simulation exactly: same seed and config, same state hash and rift length.
// tests/reference.txt is written by `node core/scripts/reference.mjs` (see that file for the format).
use quorum_core::world::{Input, Params, World};

fn parse_input(s: &str) -> (u32, Input) {
    let f: Vec<&str> = s.split(':').collect();
    let tick: u32 = f[0].parse().unwrap();
    let input = match f[1] {
        "kick" => Input::Kick,
        "heal" => Input::Heal,
        "cut" => Input::Cut(f[2].parse().unwrap()),
        "whisper" => Input::Whisper { agent: f[2].parse().unwrap(), law: f[3].parse().unwrap(), level: f[4].parse().unwrap() },
        other => panic!("unknown input {other}"),
    };
    (tick, input)
}

#[test]
fn matches_javascript() {
    let text = include_str!("reference.txt");
    let mut cases = 0;
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let part: Vec<&str> = line.split(" | ").collect();
        let name = part[0];
        let flat: Vec<f64> = part[1].split(',').map(|v| v.parse().unwrap()).collect();
        let seed = part[2];
        let mut pending: Vec<(u32, Input)> = part[3].split_whitespace().map(parse_input).collect();
        pending.reverse();
        let exact_until: u32 = part[5].trim().parse().unwrap();
        let checkpoints: Vec<(u32, u32, f64, u32)> = part[4]
            .split_whitespace()
            .map(|c| {
                let f: Vec<&str> = c.split(':').collect();
                (f[0].parse().unwrap(), u32::from_str_radix(f[1], 16).unwrap(), f[2].parse().unwrap(), u32::from_str_radix(f[3], 16).unwrap())
            })
            .collect();
        let mut w = World::new(Params::from_slice(&flat).expect("params"), seed);
        for &(tick, hash, rift, discrete) in &checkpoints {
            while w.tick < tick {
                while pending.last().map_or(false, |&(t, _)| t <= w.tick) {
                    let (_, input) = pending.pop().unwrap();
                    w.replay(input);
                }
                w.tick();
            }
            assert_eq!(format!("{:08x}", w.discrete_hash()), format!("{:08x}", discrete), "{name}: vote state at tick {tick}");
            if tick < exact_until {
                assert_eq!(format!("{:08x}", w.state_hash()), format!("{:08x}", hash), "{name}: full state hash at tick {tick}");
            }
            assert_eq!(w.rift_length(), rift, "{name}: rift length at tick {tick}");
        }
        cases += 1;
    }
    assert!(cases >= 10);
}
