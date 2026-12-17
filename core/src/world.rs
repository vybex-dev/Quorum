// The Quorum simulation core. For gossip worlds it is a line-by-line port of src/sim (world, graph, field, physics,
// protocols/gossip, metrics.stateHash), drawing from the random streams in the same order, so the same seed and config give
// the same state hash as the JavaScript version. The quorum protocols (Raft, Paxos, PBFT) stay in JavaScript.
use crate::grid::Grid;
use crate::rng::Rng;

pub const LAWS: usize = 5;
pub const GRAVITY_STRENGTH: usize = 0;
pub const FRICTION: usize = 1;
pub const GRAVITY_ANGLE: usize = 2;
pub const SPEED_LIMIT: usize = 3;
pub const PERSISTENCE: usize = 4;
// Law definitions of defaultConfig in src/sim/config.js. The wasm engine does not take overrides of these.
pub const LEVELS: [usize; LAWS] = [32, 32, 16, 32, 2];
const MIN: [f64; LAWS] = [0.0, 0.0, 0.0, 50.0, 0.0];
const MAX: [f64; LAWS] = [2.0, 1.0, 337.5, 2000.0, 1.0];
pub const CIRCULAR: [bool; LAWS] = [false, false, true, false, false];

pub const DT: f64 = 1.0 / 60.0;
const BASE_GRAVITY: f64 = 600.0;
const FOG_START: f64 = 100.0;
const FOG_RATE: f64 = 1500.0;
const FOG_MAX: f64 = 90000.0;
pub const WHISPER_COOLDOWN: u32 = 120;

pub fn level_to_value(law: usize, level: u8) -> f64 {
    MIN[law] + (level as f64 / (LEVELS[law] - 1) as f64) * (MAX[law] - MIN[law])
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum EventKind {
    Partition(f64),
    Heal,
}

#[derive(Clone, Debug)]
pub struct Event {
    pub tick: u32,
    pub kind: EventKind,
}

#[derive(Clone, Debug)]
pub struct Params {
    pub width: f64,
    pub height: f64,
    pub cell: f64,
    pub n: usize,
    pub observer_ratio: f64,
    pub sight_radius: f64,
    pub zealot_ratio: f64,
    pub liar_ratio: f64,
    pub topology: u8, // 0 knn, 1 small-world, 2 clustered, 3 islands
    pub k: usize,
    pub rewire: f64,
    pub bridge: f64,
    pub bridges: usize,
    pub latency: [usize; 2],
    pub drop: f64,
    pub median: bool, // false: plurality
    pub step_interval: u32,
    pub sample: usize,
    pub mutation: f64,
    pub commit_after: u8,
    pub objects: usize,
    pub move_speed: f64, // units per second; 0 keeps agents where they were born (the M0 to M7 behaviour)
    pub events: Vec<Event>,
}

impl Default for Params {
    fn default() -> Params {
        Params {
            width: 1600.0, height: 900.0, cell: 25.0, n: 200, observer_ratio: 0.1, sight_radius: 120.0, zealot_ratio: 0.02,
            liar_ratio: 0.0, topology: 1, k: 6, rewire: 0.1, bridge: 0.04, bridges: 3, latency: [1, 3], drop: 0.0, median: false,
            step_interval: 6, sample: 3, mutation: 0.005, commit_after: 5, objects: 20, move_speed: 0.0,
            events: vec![Event { tick: 3000, kind: EventKind::Partition(800.0) }, Event { tick: 9000, kind: EventKind::Heal }],
        }
    }
}

impl Params {
    // Flat layout used across the wasm boundary; see PARAMS in ../README.md and src/sim/wasm.js.
    pub const FIXED: usize = 23;
    pub fn from_slice(v: &[f64]) -> Option<Params> {
        if v.len() < Self::FIXED || (v.len() - Self::FIXED) % 3 != 0 {
            return None;
        }
        let mut events = Vec::new();
        for e in v[Self::FIXED..].chunks(3) {
            events.push(Event { tick: e[0] as u32, kind: if e[1] == 0.0 { EventKind::Partition(e[2]) } else { EventKind::Heal } });
        }
        let p = Params {
            width: v[0], height: v[1], cell: v[2], n: v[3] as usize, observer_ratio: v[4], sight_radius: v[5], zealot_ratio: v[6],
            topology: v[7] as u8, k: v[8] as usize, rewire: v[9], bridge: v[10], bridges: v[11] as usize,
            latency: [v[12] as usize, v[13] as usize], drop: v[14], median: v[15] != 0.0, step_interval: v[16] as u32,
            sample: v[17] as usize, mutation: v[18], commit_after: v[19] as u8, objects: v[20] as usize, move_speed: v[21],
            liar_ratio: v[22], events,
        };
        if p.n == 0 || p.n > 1 << 24 || p.cell <= 0.0 || p.step_interval == 0 || p.latency[1] < p.latency[0] || p.topology > 3 {
            return None;
        }
        Some(p)
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Object {
    pub x: f64,
    pub y: f64,
    pub vx: f64,
    pub vy: f64,
    pub r: f64,
    pub m: f64,
    pub fog: f64,
}

pub struct Field {
    pub cols: usize,
    pub rows: usize,
    pub cell: f64,
    pub owner: Vec<u32>,
    pub observed: Vec<u8>,
}

pub struct World {
    pub p: Params,
    pub rng: Rng,
    pub phys_rng: Rng,
    pub move_rng: Rng,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub belief: [Vec<u8>; LAWS],
    pub committed: [Vec<u8>; LAWS],
    pub stable: [Vec<u8>; LAWS],
    pub persuadability: Vec<f64>,
    pub zealot: Vec<u8>,
    pub observer: Vec<u8>,
    pub honest: Vec<u8>,
    // Graph in CSR form, neighbours in the order the JavaScript Maps list them.
    pub off: Vec<u32>,
    pub to: Vec<u32>,
    pub delay: Vec<u8>,
    pub up: Vec<u8>,
    pub group: Vec<i32>,
    pub group_sizes: Vec<u32>,
    pub field: Field,
    pub objects: Vec<Object>,
    pub history: Vec<[Vec<u8>; LAWS]>,
    pub tick: u32,
    pub step: u32,
    pub whisper_ready_at: u32,
    pub flips: u64,
    pub cut_x: Option<f64>,
    pub inputs: Vec<(u32, Input)>,
    values: Vec<u8>, // scratch for the vote
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Input {
    Kick,
    Whisper { agent: u32, law: u8, level: u8 },
    Cut(f64),
    Heal,
}

fn arr<T: Clone>(f: impl Fn() -> T) -> [T; LAWS] {
    [f(), f(), f(), f(), f()]
}

impl World {
    pub fn new(p: Params, seed: &str) -> World {
        let mut rng = Rng::new(seed);
        let n = p.n;
        let mut x = vec![0.0; n];
        let mut y = vec![0.0; n];
        for i in 0..n {
            x[i] = rng.range(0.0, p.width);
            y[i] = rng.range(0.0, p.height);
        }
        let mut belief = arr(|| vec![0u8; n]);
        for l in 0..LAWS {
            for i in 0..n {
                belief[l][i] = rng.int(LEVELS[l]) as u8;
            }
        }
        let committed = belief.clone();
        let persuadability: Vec<f64> = (0..n).map(|_| rng.float()).collect();
        let zealot: Vec<u8> = (0..n).map(|_| (rng.float() < p.zealot_ratio) as u8).collect();
        let observer: Vec<u8> = (0..n).map(|_| (rng.float() < p.observer_ratio) as u8).collect();
        let depth = p.latency[1] + 1;
        let grid = Grid::new(p.width, p.height, &x, &y);
        let (off, to, delay) = build_graph(&p, &x, &y, &grid, &mut rng);
        let up = vec![1u8; to.len()];
        let objects = create_objects(&p, &mut rng);
        let honest = pick_honest(p.liar_ratio, n, &mut rng);
        let mut w = World {
            phys_rng: Rng::new(&format!("{}:physics", seed)),
            move_rng: Rng::new(&format!("{}:move", seed)),
            rng, x, y, belief, committed, stable: arr(|| vec![0u8; n]), persuadability, zealot, observer, honest,
            off, to, delay, up, group: vec![], group_sizes: vec![],
            field: Field { cols: 0, rows: 0, cell: p.cell, owner: vec![], observed: vec![] },
            objects, history: (0..depth).map(|_| arr(|| vec![0u8; n])).collect(),
            tick: 0, step: 0, whisper_ready_at: 0, flips: 0, cut_x: None, inputs: vec![], values: Vec::with_capacity(64), p,
        };
        w.find_groups();
        w.rebuild_field(&grid);
        w
    }

    pub fn n(&self) -> usize {
        self.p.n
    }

    // ---- groups -------------------------------------------------------------------------------------------------

    pub fn find_groups(&mut self) {
        let n = self.n();
        let mut group = vec![-1i32; n];
        let mut sizes = Vec::new();
        let mut members: Vec<u32> = Vec::new();
        for start in 0..n {
            if group[start] >= 0 {
                continue;
            }
            let id = sizes.len() as i32;
            members.clear();
            members.push(start as u32);
            group[start] = id;
            let mut head = 0;
            while head < members.len() {
                let i = members[head] as usize;
                head += 1;
                for e in self.off[i] as usize..self.off[i + 1] as usize {
                    let t = self.to[e] as usize;
                    if self.up[e] == 1 && group[t] < 0 {
                        group[t] = id;
                        members.push(t as u32);
                    }
                }
            }
            sizes.push(members.len() as u32);
        }
        self.group = group;
        self.group_sizes = sizes;
    }

    // ---- field --------------------------------------------------------------------------------------------------

    // Each cell obeys its nearest agent (ties to the lower index); a cell is observed if its centre is within the sight radius
    // of an observer. Agents that do not move do this once, moving agents redo it as they go.
    fn rebuild_field(&mut self, grid: &Grid) {
        let (w, h, cell) = (self.p.width, self.p.height, self.p.cell);
        let cols = (w / cell).ceil() as usize;
        let rows = (h / cell).ceil() as usize;
        let mut owner = vec![0u32; cols * rows];
        let mut near = Vec::with_capacity(2);
        for r in 0..rows {
            for c in 0..cols {
                let (px, py) = ((c as f64 + 0.5) * cell, (r as f64 + 0.5) * cell);
                grid.nearest(&self.x, &self.y, px, py, 1, |_| true, &mut near);
                owner[r * cols + c] = near[0].1;
            }
        }
        let mut observed = vec![0u8; cols * rows];
        let observer_grid_points: Vec<usize> = (0..self.n()).filter(|&i| self.observer[i] == 1).collect();
        let radius = self.p.sight_radius;
        let reach = (radius / cell).ceil() as isize + 1;
        for &i in &observer_grid_points {
            let (cx, cy) = ((self.x[i] / cell).floor() as isize, (self.y[i] / cell).floor() as isize);
            for r in (cy - reach).max(0)..=(cy + reach).min(rows as isize - 1) {
                for c in (cx - reach).max(0)..=(cx + reach).min(cols as isize - 1) {
                    let (px, py) = ((c as f64 + 0.5) * cell, (r as f64 + 0.5) * cell);
                    let (dx, dy) = (self.x[i] - px, self.y[i] - py);
                    if dx * dx + dy * dy <= radius * radius {
                        observed[r as usize * cols + c as usize] = 1;
                    }
                }
            }
        }
        self.field = Field { cols, rows, cell, owner, observed };
    }

    pub fn cell_at(&self, px: f64, py: f64) -> usize {
        let f = &self.field;
        let c = ((px / f.cell).floor()).max(0.0).min((f.cols - 1) as f64) as usize;
        let r = ((py / f.cell).floor()).max(0.0).min((f.rows - 1) as f64) as usize;
        r * f.cols + c
    }

    // ---- tick ---------------------------------------------------------------------------------------------------

    pub fn tick(&mut self) {
        for k in 0..self.p.events.len() {
            let e = self.p.events[k].clone();
            if e.tick == self.tick {
                self.apply_event(e.kind);
            }
        }
        if self.tick % self.p.step_interval == 0 {
            self.gossip_step();
            if self.p.move_speed > 0.0 {
                self.move_agents();
            }
        }
        self.step_physics();
        self.tick += 1;
    }

    fn apply_event(&mut self, kind: EventKind) {
        match kind {
            EventKind::Partition(cut) => {
                for i in 0..self.n() {
                    for e in self.off[i] as usize..self.off[i + 1] as usize {
                        let t = self.to[e] as usize;
                        if (self.x[i] < cut) != (self.x[t] < cut) {
                            self.up[e] = 0;
                        }
                    }
                }
                self.cut_x = Some(cut);
            }
            EventKind::Heal => {
                self.up.iter_mut().for_each(|u| *u = 1);
                self.cut_x = None;
            }
        }
        self.find_groups();
    }

    // ---- gossip -------------------------------------------------------------------------------------------------

    fn gossip_step(&mut self) {
        let n = self.n();
        let depth = self.history.len();
        let now = self.step as usize % depth;
        for law in 0..LAWS {
            let (src, dst) = (&self.belief[law], &mut self.history[now][law]);
            dst.copy_from_slice(src);
        }
        let (mutation, commit_after, drop) = (self.p.mutation, self.p.commit_after, self.p.drop);
        let size = self.p.sample;
        let step = self.step as usize;
        let mut values = std::mem::take(&mut self.values);
        for law in 0..LAWS {
            let levels = LEVELS[law];
            for i in 0..n {
                let own = self.history[now][law][i];
                let mut next = own;
                if self.zealot[i] == 0 {
                    if self.rng.float() < mutation {
                        next = self.rng.int(levels) as u8;
                    } else if self.rng.float() < self.persuadability[i] {
                        values.clear();
                        values.push(own);
                        for e in self.off[i] as usize..self.off[i + 1] as usize {
                            if self.up[e] == 0 || (drop > 0.0 && self.rng.float() < drop) {
                                continue;
                            }
                            let d = (self.delay[e] as usize).min(step);
                            values.push(self.history[(step - d + depth) % depth][law][self.to[e] as usize]);
                        }
                        // Section 7.5: look at a random sample of neighbours, without repeats.
                        if size > 0 && values.len() - 1 > size {
                            let len = values.len();
                            for a in 1..=size {
                                let b = a + self.rng.int(len - a);
                                values.swap(a, b);
                            }
                            values.truncate(size + 1);
                        }
                        next = if self.p.median { median(&mut values) } else { plurality(&values, own, &mut self.rng) };
                    }
                }
                self.belief[law][i] = next;
                self.stable[law][i] = if next == own { (self.stable[law][i] as u16 + 1).min(255) as u8 } else { 0 };
                if self.stable[law][i] >= commit_after && self.committed[law][i] != next {
                    self.committed[law][i] = next;
                    self.flips += 1;
                }
            }
        }
        self.values = values;
        self.step += 1;
    }

    // ---- moving agents (new in M8) ------------------------------------------------------------------------------

    // Agents drift as a seeded random walk and bounce off the walls. Links are social ties, so they stay with the agent;
    // only the physics field (which agent owns which cell) and the observed cells change. Own random stream, so a world
    // with move_speed 0 is untouched.
    fn move_agents(&mut self) {
        let reach = self.p.move_speed * self.p.step_interval as f64 * DT;
        let (w, h) = (self.p.width, self.p.height);
        for i in 0..self.n() {
            let dx = self.move_rng.range(-1.0, 1.0) * reach;
            let dy = self.move_rng.range(-1.0, 1.0) * reach;
            self.x[i] = reflect(self.x[i] + dx, w);
            self.y[i] = reflect(self.y[i] + dy, h);
        }
        let grid = Grid::new(w, h, &self.x, &self.y);
        self.rebuild_field(&grid);
    }

    // ---- physics ------------------------------------------------------------------------------------------------

    fn step_physics(&mut self) {
        let (width, height) = (self.p.width, self.p.height);
        for k in 0..self.objects.len() {
            let (ox, oy) = (self.objects[k].x, self.objects[k].y);
            let a = self.field.owner[self.cell_at(ox, oy)] as usize;
            let value = |law: usize| level_to_value(law, self.committed[law][a]);
            let g = value(GRAVITY_STRENGTH) * BASE_GRAVITY;
            let theta = (value(GRAVITY_ANGLE) * std::f64::consts::PI) / 180.0;
            let damp = 1.0 - value(FRICTION) * DT;
            let limit = value(SPEED_LIMIT);
            let o = &mut self.objects[k];
            o.vx += libm::sin(theta) * g * DT;
            o.vy += libm::cos(theta) * g * DT;
            o.vx *= damp;
            o.vy *= damp;
            let speed = (o.vx * o.vx + o.vy * o.vy).sqrt();
            if speed > limit {
                o.vx *= limit / speed;
                o.vy *= limit / speed;
            }
            o.x += o.vx * DT;
            o.y += o.vy * DT;
        }
        // A superposed object is a blur of possible positions: it neither hits nor is hit.
        for i in 0..self.objects.len() {
            if self.objects[i].fog > 0.0 {
                continue;
            }
            for j in i + 1..self.objects.len() {
                if self.objects[j].fog == 0.0 {
                    let (left, right) = self.objects.split_at_mut(j);
                    collide(&mut left[i], &mut right[0]);
                }
            }
        }
        for o in self.objects.iter_mut() {
            if o.x < o.r { o.x = o.r; o.vx = o.vx.abs(); }
            if o.x > width - o.r { o.x = width - o.r; o.vx = -o.vx.abs(); }
            if o.y < o.r { o.y = o.r; o.vy = o.vy.abs(); }
            if o.y > height - o.r { o.y = height - o.r; o.vy = -o.vy.abs(); }
        }
        for k in 0..self.objects.len() {
            self.observe(k);
        }
    }

    fn observe(&mut self, k: usize) {
        let o = self.objects[k];
        let cell = self.cell_at(o.x, o.y);
        let persists = self.committed[PERSISTENCE][self.field.owner[cell] as usize] as usize == LEVELS[PERSISTENCE] - 1;
        let watched = self.field.observed[cell] == 1;
        if o.fog == 0.0 {
            if !persists && !watched {
                self.objects[k].fog = FOG_START;
            }
        } else if persists || watched {
            self.collapse(k);
        } else {
            self.objects[k].fog = FOG_MAX.min(o.fog + FOG_RATE * DT);
        }
    }

    fn gauss(&mut self) -> f64 {
        let r = libm::sqrt(-2.0 * libm::log(1.0 - self.phys_rng.float()));
        r * libm::cos(2.0 * std::f64::consts::PI * self.phys_rng.float())
    }

    fn collapse(&mut self, k: usize) {
        let sd = self.objects[k].fog.sqrt();
        let dx = self.gauss() * sd;
        let dy = self.gauss() * sd;
        let (w, h) = (self.p.width, self.p.height);
        let o = &mut self.objects[k];
        o.x = (w - o.r).min(o.r.max(o.x + dx));
        o.y = (h - o.r).min(o.r.max(o.y + dy));
        o.fog = 0.0;
    }

    // ---- player input -------------------------------------------------------------------------------------------

    pub fn kick(&mut self) {
        self.inputs.push((self.tick, Input::Kick));
        for k in 0..self.objects.len() {
            let dx = self.phys_rng.range(-500.0, 500.0);
            let dy = self.phys_rng.range(200.0, 700.0);
            self.objects[k].vx += dx;
            self.objects[k].vy -= dy;
        }
    }

    pub fn cut(&mut self, x: f64) {
        self.inputs.push((self.tick, Input::Cut(x)));
        self.apply_event(EventKind::Partition(x));
    }

    pub fn heal(&mut self) {
        self.inputs.push((self.tick, Input::Heal));
        self.apply_event(EventKind::Heal);
    }

    // Returns 0 refused (invalid), 1 refused (cooldown), 2 heard and resisted, 3 adopted.
    pub fn whisper(&mut self, agent: usize, law: usize, level: usize) -> u8 {
        if agent >= self.n() || law >= LAWS || level >= LEVELS[law] {
            return 0;
        }
        if self.tick < self.whisper_ready_at {
            return 1;
        }
        self.inputs.push((self.tick, Input::Whisper { agent: agent as u32, law: law as u8, level: level as u8 }));
        self.whisper_ready_at = self.tick + WHISPER_COOLDOWN;
        let adopted = self.rng.float() < self.persuadability[agent] && self.zealot[agent] == 0;
        if adopted {
            self.belief[law][agent] = level as u8;
            self.stable[law][agent] = 0;
        }
        2 + adopted as u8
    }

    pub fn replay(&mut self, input: Input) {
        match input {
            Input::Kick => self.kick(),
            Input::Whisper { agent, law, level } => { self.whisper(agent as usize, law as usize, level as usize); }
            Input::Cut(x) => self.cut(x),
            Input::Heal => self.heal(),
        }
    }

    // ---- metrics ------------------------------------------------------------------------------------------------

    // FNV-1a over the full mutable state, the byte layout of metrics.stateHash in JavaScript. Moving agents add their
    // positions and stream at the end; a world that does not move hashes exactly as the JavaScript one does.
    pub fn state_hash(&self) -> u32 {
        let mut h: u32 = 0x811c9dc5;
        let mut feed = |bytes: &[u8]| {
            for &b in bytes {
                h = (h ^ b as u32).wrapping_mul(0x01000193);
            }
        };
        for set in [&self.belief, &self.committed, &self.stable] {
            for a in set.iter() {
                feed(a);
            }
        }
        for slot in &self.history {
            for a in slot.iter() {
                feed(a);
            }
        }
        for o in &self.objects {
            for v in [o.x, o.y, o.vx, o.vy, o.fog] {
                feed(&v.to_le_bytes());
            }
        }
        let mut words = vec![self.tick, self.whisper_ready_at];
        words.extend_from_slice(&self.rng.state());
        words.extend_from_slice(&self.phys_rng.state());
        for v in words {
            feed(&v.to_le_bytes());
        }
        if self.p.move_speed > 0.0 {
            for i in 0..self.n() {
                feed(&self.x[i].to_le_bytes());
                feed(&self.y[i].to_le_bytes());
            }
            for v in self.move_rng.state() {
                feed(&v.to_le_bytes());
            }
        }
        h
    }

    // The same hash without objects and the physics stream: only what the votes depend on. It is what must match the
    // JavaScript version at all times, since object floats can differ in the last bit (see core/scripts/reference.mjs).
    pub fn discrete_hash(&self) -> u32 {
        let mut h: u32 = 0x811c9dc5;
        let mut feed = |bytes: &[u8]| {
            for &b in bytes {
                h = (h ^ b as u32).wrapping_mul(0x01000193);
            }
        };
        for set in [&self.belief, &self.committed, &self.stable] {
            for a in set.iter() {
                feed(a);
            }
        }
        for slot in &self.history {
            for a in slot.iter() {
                feed(a);
            }
        }
        let mut words = vec![self.tick, self.whisper_ready_at];
        words.extend_from_slice(&self.rng.state());
        for v in words {
            feed(&v.to_le_bytes());
        }
        h
    }

    // Number of adjacent field-cell pairs whose owners disagree on some committed law, times the cell size (metrics.riftLength).
    pub fn rift_length(&self) -> f64 {
        let f = &self.field;
        let differ = |a: usize, b: usize| (0..LAWS).any(|l| self.committed[l][a] != self.committed[l][b]);
        let mut edges = 0usize;
        for r in 0..f.rows {
            for c in 0..f.cols {
                let a = f.owner[r * f.cols + c] as usize;
                if c + 1 < f.cols && differ(a, f.owner[r * f.cols + c + 1] as usize) { edges += 1; }
                if r + 1 < f.rows && differ(a, f.owner[(r + 1) * f.cols + c] as usize) { edges += 1; }
            }
        }
        edges as f64 * f.cell
    }
}

fn reflect(v: f64, max: f64) -> f64 {
    let mut v = v;
    if v < 0.0 { v = -v; }
    if v >= max { v = 2.0 * max - v; }
    v.max(0.0).min(max - 1e-9)
}

// ---- helpers mirroring the JavaScript modules -----------------------------------------------------------------------

fn median(values: &mut [u8]) -> u8 {
    values.sort_unstable();
    values[values.len() >> 1]
}

// Plurality with ties kept on the agent's own belief, otherwise a seeded pick among the tied values in order of first appearance.
fn plurality(values: &[u8], own: u8, rng: &mut Rng) -> u8 {
    let mut counts: [(u8, u32); 64] = [(0, 0); 64];
    let mut kinds = 0;
    let mut best = 0;
    for &v in values {
        let at = match counts[..kinds].iter().position(|&(k, _)| k == v) {
            Some(at) => at,
            None => { counts[kinds] = (v, 0); kinds += 1; kinds - 1 }
        };
        counts[at].1 += 1;
        best = best.max(counts[at].1);
    }
    if counts[..kinds].iter().any(|&(k, c)| k == own && c == best) {
        return own;
    }
    let mut tied = [0u8; 64];
    let mut t = 0;
    for &(k, c) in &counts[..kinds] {
        if c == best { tied[t] = k; t += 1; }
    }
    tied[rng.int(t)]
}

fn create_objects(p: &Params, rng: &mut Rng) -> Vec<Object> {
    (0..p.objects)
        .map(|_| {
            let r = rng.range(10.0, 22.0);
            Object {
                x: rng.range(r, p.width - r), y: rng.range(r, p.height / 2.0),
                vx: rng.range(-300.0, 300.0), vy: rng.range(-100.0, 100.0), r, m: r * r, fog: 0.0,
            }
        })
        .collect()
}

// Exactly round(ratio * n) liars by a seeded shuffle; draws nothing when there are none.
fn pick_honest(ratio: f64, n: usize, rng: &mut Rng) -> Vec<u8> {
    let mut honest = vec![1u8; n];
    let liars = (ratio * n as f64).round() as usize;
    if liars == 0 {
        return honest;
    }
    let mut order: Vec<usize> = (0..n).collect();
    for i in (1..n).rev() {
        let j = rng.int(i + 1);
        order.swap(i, j);
    }
    for &i in &order[..liars] {
        honest[i] = 0;
    }
    honest
}

fn collide(a: &mut Object, b: &mut Object) {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let min = a.r + b.r;
    let d2 = dx * dx + dy * dy;
    if d2 >= min * min || d2 == 0.0 {
        return;
    }
    let d = d2.sqrt();
    let (nx, ny) = (dx / d, dy / d);
    let push = (min - d) / (a.m + b.m);
    a.x -= nx * push * b.m; a.y -= ny * push * b.m;
    b.x += nx * push * a.m; b.y += ny * push * a.m;
    let approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if approach >= 0.0 {
        return;
    }
    let j = (-2.0 * approach) / (1.0 / a.m + 1.0 / b.m);
    a.vx -= (j / a.m) * nx; a.vy -= (j / a.m) * ny;
    b.vx += (j / b.m) * nx; b.vy += (j / b.m) * ny;
}

// Topologies of section 6.3, drawing from the rng in the order src/sim/graph.js does. Returns the graph in CSR form.
fn build_graph(p: &Params, x: &[f64], y: &[f64], grid: &Grid, rng: &mut Rng) -> (Vec<u32>, Vec<u32>, Vec<u8>) {
    let n = x.len();
    let mut links: Vec<Vec<(u32, u8)>> = vec![Vec::new(); n];
    let connect = |links: &mut Vec<Vec<(u32, u8)>>, rng: &mut Rng, i: usize, j: usize| -> bool {
        if i == j || links[i].iter().any(|&(t, _)| t as usize == j) {
            return false;
        }
        let d = (p.latency[0] + rng.int(p.latency[1] - p.latency[0] + 1)) as u8;
        links[i].push((j as u32, d));
        links[j].push((i as u32, d));
        true
    };
    let blocked = p.topology == 2 || p.topology == 3;
    let (min_x, max_x) = x.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &v| (lo.min(v), hi.max(v)));
    let (min_y, max_y) = y.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), &v| (lo.min(v), hi.max(v)));
    let (mid_x, mid_y) = ((min_x + max_x) / 2.0, (min_y + max_y) / 2.0);
    let block: Vec<u8> = (0..n).map(|i| (if x[i] < mid_x { 0 } else { 1 }) + (if y[i] < mid_y { 0 } else { 2 })).collect();
    let rewiring = if p.topology == 1 { p.rewire } else { 0.0 };
    let want = (p.k + 1) / 2 + 1;
    let mut near = Vec::with_capacity(want + 1);
    for i in 0..n {
        grid.nearest(x, y, x[i], y[i], want, |j| j != i && (!blocked || block[j] == block[i]), &mut near);
        for &(_, j) in near.clone().iter() {
            if rng.float() < rewiring {
                let other = rng.int(n);
                connect(&mut links, rng, i, other);
            } else {
                connect(&mut links, rng, i, j as usize);
            }
        }
    }
    let outside = |rng: &mut Rng, i: usize| -> usize {
        loop {
            let j = rng.int(n);
            if block[j] != block[i] {
                return j;
            }
        }
    };
    if p.topology == 2 {
        for i in 0..n {
            if rng.float() < p.bridge {
                let j = outside(rng, i);
                connect(&mut links, rng, i, j);
            }
        }
    } else if p.topology == 3 {
        let members: Vec<Vec<usize>> = (0..4u8).map(|b| (0..n).filter(|&i| block[i] == b).collect()).collect();
        for b in 0..4 {
            let (from, to) = (&members[b], &members[(b + 1) % 4]);
            if from.is_empty() || to.is_empty() {
                continue;
            }
            let (mut made, mut tries) = (0, 0);
            while made < p.bridges && tries < 100_000 {
                tries += 1;
                let a = from[rng.int(from.len())];
                let c = to[rng.int(to.len())];
                if connect(&mut links, rng, a, c) {
                    made += 1;
                }
            }
        }
    }
    let mut off = Vec::with_capacity(n + 1);
    let (mut to, mut delay) = (Vec::new(), Vec::new());
    off.push(0u32);
    for l in &links {
        for &(t, d) in l {
            to.push(t);
            delay.push(d);
        }
        off.push(to.len() as u32);
    }
    (off, to, delay)
}
