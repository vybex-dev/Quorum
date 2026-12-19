// The field: the map is a grid of cells, and each cell obeys its nearest agent. That agent's committed laws are the
// laws in force there. Ownership is computed once; the Rust core recomputes it when agents move.
export function buildField({ width, height, cell }, x, y) {
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const owner = new Uint16Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = (c + 0.5) * cell, py = (r + 0.5) * cell;
      let best = Infinity;
      for (let i = 0; i < x.length; i++) {
        const d = (x[i] - px) ** 2 + (y[i] - py) ** 2;
        if (d < best) { best = d; owner[r * cols + c] = i; }
      }
    }
  }
  return { cols, rows, cell, owner };
}

export function cellAt(field, px, py) {
  const c = Math.min(field.cols - 1, Math.max(0, Math.floor(px / field.cell)));
  const r = Math.min(field.rows - 1, Math.max(0, Math.floor(py / field.cell)));
  return r * field.cols + c;
}

export function agentAt(field, px, py) {
  return field.owner[cellAt(field, px, py)];
}

// Observation (matters for the persistence law): a cell is observed if its centre lies within the sight radius of at least one observer.
// Observers do not move, so this is computed once.
export function observedCells(field, x, y, observer, radius) {
  const { cols, rows, cell } = field;
  const seen = new Uint8Array(cols * rows);
  const watchers = [];
  for (let i = 0; i < observer.length; i++) if (observer[i]) watchers.push(i);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = (c + 0.5) * cell, py = (r + 0.5) * cell;
      for (const i of watchers) {
        if ((x[i] - px) ** 2 + (y[i] - py) ** 2 <= radius * radius) { seen[r * cols + c] = 1; break; }
      }
    }
  }
  return seen;
}
