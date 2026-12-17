// Spatial hash for nearest-agent queries. Replaces the O(n) scans of the JavaScript version, which cannot reach 20,000 agents.
// Results are ordered by (squared distance, index), exactly the order the JavaScript sort and strict `<` scan produce.
pub struct Grid {
    size: f64,
    cols: usize,
    rows: usize,
    start: Vec<u32>, // CSR: agents of bucket b are items[start[b]..start[b + 1]], in ascending index order
    items: Vec<u32>,
}

impl Grid {
    pub fn new(width: f64, height: f64, x: &[f64], y: &[f64]) -> Grid {
        let n = x.len().max(1);
        // About two agents per bucket.
        let size = ((width * height * 2.0) / n as f64).sqrt().max(1.0);
        let cols = (width / size).ceil() as usize + 1;
        let rows = (height / size).ceil() as usize + 1;
        let mut grid = Grid { size, cols, rows, start: vec![0; cols * rows + 1], items: vec![0; x.len()] };
        let bucket: Vec<usize> = (0..x.len()).map(|i| grid.bucket_of(x[i], y[i])).collect();
        for &b in &bucket {
            grid.start[b + 1] += 1;
        }
        for b in 0..cols * rows {
            grid.start[b + 1] += grid.start[b];
        }
        let mut fill = grid.start.clone();
        for (i, &b) in bucket.iter().enumerate() {
            grid.items[fill[b] as usize] = i as u32;
            fill[b] += 1;
        }
        grid
    }

    fn col(&self, px: f64) -> usize {
        ((px / self.size).floor().max(0.0) as usize).min(self.cols - 1)
    }
    fn row(&self, py: f64) -> usize {
        ((py / self.size).floor().max(0.0) as usize).min(self.rows - 1)
    }
    fn bucket_of(&self, px: f64, py: f64) -> usize {
        self.row(py) * self.cols + self.col(px)
    }

    // The k nearest accepted agents to (px, py), nearest first, ties to the lower index.
    pub fn nearest<F: Fn(usize) -> bool>(&self, x: &[f64], y: &[f64], px: f64, py: f64, k: usize, accept: F, out: &mut Vec<(f64, u32)>) {
        out.clear();
        let (c0, r0) = (self.col(px) as isize, self.row(py) as isize);
        let reach = self.cols.max(self.rows) as isize;
        let visit = |b: usize, out: &mut Vec<(f64, u32)>| {
            for &i in &self.items[self.start[b] as usize..self.start[b + 1] as usize] {
                let i = i as usize;
                if !accept(i) {
                    continue;
                }
                let (dx, dy) = (x[i] - px, y[i] - py);
                let d = dx * dx + dy * dy;
                let at = out.partition_point(|&(od, oi)| od < d || (od == d && (oi as usize) < i));
                if at < k {
                    out.insert(at, (d, i as u32));
                    out.truncate(k);
                }
            }
        };
        let (cols, rows) = (self.cols as isize, self.rows as isize);
        for ring in 0..=reach {
            for r in (r0 - ring).max(0)..=(r0 + ring).min(rows - 1) {
                let b = r as usize * self.cols;
                if r == r0 - ring || r == r0 + ring {
                    for c in (c0 - ring).max(0)..=(c0 + ring).min(cols - 1) {
                        visit(b + c as usize, out);
                    }
                } else {
                    // Only the two side cells are new in the middle rows of a ring.
                    if c0 - ring >= 0 {
                        visit(b + (c0 - ring) as usize, out);
                    }
                    if c0 + ring < cols {
                        visit(b + (c0 + ring) as usize, out);
                    }
                }
            }
            // Anything not yet visited is at least `ring * size` away.
            if out.len() == k {
                let reach = ring as f64 * self.size;
                if out[k - 1].0 < reach * reach {
                    break;
                }
            }
        }
    }
}
