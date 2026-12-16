// Rifts: boundaries between adjacent field cells whose committed values differ.
// Derived from state, never stored in it, so it cannot affect determinism.
export function computeRifts(field, committed, laws, weights) {
  const { cols, rows, owner } = field;
  const stress = new Float32Array(cols * rows);
  const edges = []; // [col, row, vertical (1) or horizontal (0), strength]
  const difference = (a, b) => {
    let sum = 0;
    for (let l = 0; l < laws.length; l++) {
      sum += weights[l] * Math.abs(committed[l][a] - committed[l][b]) / (laws[l].levels - 1);
    }
    return sum;
  };
  const worst = laws.map(() => new Float32Array(cols * rows));
  const visit = (i, j) => {
    const a = owner[i], b = owner[j];
    for (let l = 0; l < laws.length; l++) {
      const d = Math.abs(committed[l][a] - committed[l][b]) / (laws[l].levels - 1);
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
