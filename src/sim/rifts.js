// Rifts: boundaries between adjacent field cells whose committed values differ.
// Derived from state, never stored in it, so it cannot affect determinism.
// Normalised distance between two levels of one law. Directions wrap around, so level 15 is next to level 0.
function gap(law, a, b) {
  const d = Math.abs(a - b);
  return law.circular ? Math.min(d, law.levels - d) / (law.levels / 2) : d / (law.levels - 1);
}

export function computeRifts(field, committed, laws, weights) {
  const { cols, rows, owner } = field;
  const stress = new Float32Array(cols * rows);
  const edges = []; // [col, row, vertical (1) or horizontal (0), strength]
  const difference = (a, b) => {
    let sum = 0;
    for (let l = 0; l < laws.length; l++) {
      sum += weights[l] * gap(laws[l], committed[l][a], committed[l][b]);
    }
    return sum;
  };
  const worst = laws.map(() => new Float32Array(cols * rows));
  const visit = (i, j) => {
    const a = owner[i], b = owner[j];
    for (let l = 0; l < laws.length; l++) {
      const d = gap(laws[l], committed[l][a], committed[l][b]);
      if (d > worst[l][i]) worst[l][i] = d;
      if (d > worst[l][j]) worst[l][j] = d;
    }
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c + 1 < cols) {
        visit(i, i + 1);
        const d = difference(owner[i], owner[i + 1]);
        if (d > 0) edges.push([c + 1, r, 1, d]);
      }
      if (r + 1 < rows) {
        visit(i, i + cols);
        const d = difference(owner[i], owner[i + cols]);
        if (d > 0) edges.push([c, r + 1, 0, d]);
      }
    }
  }
  // Per cell: largest difference against its four neighbours, per law, then weighted sum.
  for (let i = 0; i < stress.length; i++) {
    for (let l = 0; l < laws.length; l++) stress[i] += weights[l] * worst[l][i];
  }
  return { stress, edges, length: edges.length * field.cell };
}

// The same boundaries as computeRifts, as one flat Float32Array of [col, row, vertical, strength] quadruples. Large worlds have
// tens of thousands of them, and an array of arrays that size is slow to build, to send between threads and to collect.
export function computeRiftsFlat(field, committed, laws, weights) {
  const { cols, rows, owner } = field;
  const out = [];
  const difference = (a, b) => {
    let sum = 0;
    for (let l = 0; l < laws.length; l++) sum += weights[l] * gap(laws[l], committed[l][a], committed[l][b]);
    return sum;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c + 1 < cols) { const d = difference(owner[i], owner[i + 1]); if (d > 0) out.push(c + 1, r, 1, d); }
      if (r + 1 < rows) { const d = difference(owner[i], owner[i + cols]); if (d > 0) out.push(c, r + 1, 0, d); }
    }
  }
  return { flat: Float32Array.from(out), length: (out.length / 4) * field.cell };
}
