// Each cell obeys its nearest agent. Agents do not move in M0, so ownership is computed once.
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

export function agentAt(field, px, py) {
  const c = Math.min(field.cols - 1, Math.max(0, Math.floor(px / field.cell)));
  const r = Math.min(field.rows - 1, Math.max(0, Math.floor(py / field.cell)));
  return field.owner[r * field.cols + c];
}
