// Seeded PRNG (sfc32), bit-for-bit the same stream as src/sim/rng.js. All simulation randomness goes through this.
#[derive(Clone)]
pub struct Rng {
    a: u32,
    b: u32,
    c: u32,
    d: u32,
}

impl Rng {
    pub fn new(seed: &str) -> Rng {
        // The JS version hashes UTF-16 code units, so this does too.
        let units: Vec<u16> = seed.encode_utf16().collect();
        let mut h: u32 = 1779033703 ^ (units.len() as u32);
        for &u in &units {
            h = (h ^ u as u32).wrapping_mul(3432918353);
            h = h.rotate_left(13);
        }
        let mut next32 = || {
            h = (h ^ (h >> 16)).wrapping_mul(2246822507);
            h = (h ^ (h >> 13)).wrapping_mul(3266489909);
            h ^= h >> 16;
            h
        };
        let a = next32();
        let b = next32();
        let c = next32();
        let d = next32();
        Rng { a, b, c, d }
    }

    pub fn float(&mut self) -> f64 {
        let t = self.a.wrapping_add(self.b).wrapping_add(self.d);
        self.d = self.d.wrapping_add(1);
        self.a = self.b ^ (self.b >> 9);
        self.b = self.c.wrapping_add(self.c << 3);
        self.c = self.c.rotate_left(21).wrapping_add(t);
        t as f64 / 4294967296.0
    }

    pub fn int(&mut self, n: usize) -> usize {
        (self.float() * n as f64).floor() as usize
    }

    pub fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + self.float() * (hi - lo)
    }

    pub fn state(&self) -> [u32; 4] {
        [self.a, self.b, self.c, self.d]
    }
}
