// Viridis stops: perceptually uniform and colour-blind safe.
const STOPS = [[68,1,84],[59,82,139],[33,145,140],[94,201,98],[253,231,37]];
export function colour(t) {
  const p = t * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(p)), f = p - i;
  const c = STOPS[i].map((v, n) => Math.round(v + (STOPS[i + 1][n] - v) * f));
  return `rgb(${c.join(',')})`;
}

// Glowing boundaries. Width and brightness both grow with the difference.
// Edges are grouped by strength so the canvas strokes a few long paths instead of thousands.
const BANDS = 4;
function drawRifts(ctx, field, rifts, time) {
  const { cell } = field;
  const paths = Array.from({ length: BANDS }, () => new Path2D());
  for (const [c, r, vertical, strength] of rifts.edges) {
    const path = paths[Math.min(BANDS - 1, Math.floor(strength * BANDS))];
    path.moveTo(c * cell, r * cell);
    path.lineTo(c * cell + (vertical ? 0 : cell), r * cell + (vertical ? cell : 0));
  }
  ctx.lineCap = 'square';
  paths.forEach((path, band) => {
    const s = (band + 0.5) / BANDS;
    const shimmer = 0.8 + 0.2 * Math.sin(time / 180 + band * 1.7);
    ctx.strokeStyle = `hsla(${300 + 40 * Math.sin(time / 600 + band)}, 100%, 65%, ${(0.1 + 0.35 * s) * shimmer})`;
    ctx.lineWidth = 3 + 9 * s;
    ctx.stroke(path);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.15 + 0.75 * s) * shimmer})`;
    ctx.lineWidth = 0.5 + 2.5 * s;
    ctx.stroke(path);
  });
}

// Gravity direction, shown as arrows so it never relies on colour. Level 0 points down, then clockwise.
function drawArrows(ctx, field, committed, levels) {
  const { cell, cols, rows, owner } = field;
  ctx.lineCap = 'round';
  for (let r = 1; r < rows; r += 3) {
    for (let c = 1; c < cols; c += 3) {
      const theta = (committed[owner[r * cols + c]] / levels) * Math.PI * 2;
      const dx = Math.sin(theta), dy = Math.cos(theta);
      const x = (c + 0.5) * cell, y = (r + 0.5) * cell, tx = x + dx * 26, ty = y + dy * 26;
      const head = (ax, ay) => { ctx.moveTo(tx, ty); ctx.lineTo(tx + ax, ty + ay); };
      const a = Math.cos(0.5) * 10, b = Math.sin(0.5) * 10;
      for (const [width, style] of [[6, '#000'], [3, '#fff']]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x - dx * 26, y - dy * 26); ctx.lineTo(tx, ty);
        head(-(dx * a - dy * b), -(dy * a + dx * b));
        head(-(dx * a + dy * b), -(dy * a - dx * b));
        ctx.stroke();
      }
    }
  }
}

export function draw(ctx, scene, frame, view, time) {
  const { config, field, x, y, edges, zealot, honest, persuadability } = scene;
  const { width, height } = config.world;
  const law = view.law;
  const levels = Object.values(config.laws)[law].levels;
  const shade = (level) => colour(level / (levels - 1));

  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 0.6;
  for (let r = 0; r < field.rows; r++) {
    for (let c = 0; c < field.cols; c++) {
      ctx.fillStyle = shade(frame.committed[law][field.owner[r * field.cols + c]]);
      ctx.fillRect(c * field.cell, r * field.cell, field.cell, field.cell);
    }
  }
  ctx.globalAlpha = 1;

  if (view.sight) { // cells no observer can see: objects may dissolve here when persistence is off
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (let r = 0; r < field.rows; r++) {
      for (let c = 0; c < field.cols; c++) {
        if (!field.observed[r * field.cols + c]) ctx.fillRect(c * field.cell, r * field.cell, field.cell, field.cell);
      }
    }
  }
  if (view.law === 2) drawArrows(ctx, field, frame.committed[2], levels);

  if (view.rifts) drawRifts(ctx, field, frame.rifts, time);

  if (view.links) {
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [a, b] of edges) { ctx.moveTo(x[a], y[a]); ctx.lineTo(x[b], y[b]); }
    ctx.stroke();
  }

  if (view.links && frame.down.length) {
    ctx.strokeStyle = '#ff6b6b';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    for (const [a, b] of frame.down) { ctx.moveTo(x[a], y[a]); ctx.lineTo(x[b], y[b]); }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (frame.cutX !== null) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.setLineDash([18, 12]);
    ctx.beginPath();
    ctx.moveTo(frame.cutX, 0);
    ctx.lineTo(frame.cutX, height);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.font = '16px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let i = 0; i < x.length; i++) {
    ctx.fillStyle = shade(frame.belief[law][i]);
    ctx.strokeStyle = zealot[i] ? '#fff' : '#000';
    ctx.lineWidth = zealot[i] ? 4 : 1.5;
    const radius = view.size ? 3 + 9 * persuadability[i] : 7;
    ctx.beginPath();
    if (!honest[i]) { // triangle = liar
      ctx.moveTo(x[i], y[i] - 10); ctx.lineTo(x[i] + 9, y[i] + 7); ctx.lineTo(x[i] - 9, y[i] + 7); ctx.closePath();
      ctx.strokeStyle = '#f33';
      ctx.lineWidth = 3;
    } else if (zealot[i]) ctx.rect(x[i] - 8, y[i] - 8, 16, 16); // square = zealot
    else ctx.arc(x[i], y[i], radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (view.numbers) { ctx.fillStyle = '#fff'; ctx.fillText(frame.belief[law][i], x[i], y[i] - 11); }
  }

  // White diamond: a Raft leader, or a Paxos agent with a proposal in flight.
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 3;
  for (const i of frame.leaders) {
    ctx.beginPath();
    ctx.moveTo(x[i], y[i] - 18); ctx.lineTo(x[i] + 18, y[i]);
    ctx.lineTo(x[i], y[i] + 18); ctx.lineTo(x[i] - 18, y[i]);
    ctx.closePath();
    ctx.stroke();
  }

  const picked = frame.inspected;
  if (picked) {
    const i = picked.id;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const { from } of picked.heard) { ctx.moveTo(x[i], y[i]); ctx.lineTo(x[from], y[from]); }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x[i], y[i], 16, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  ctx.strokeStyle = '#000';
  ctx.lineWidth = 2;
  for (const o of frame.objects) {
    if (o.sigma > 0) { // superposed: a fog of possible positions, with the mean drawn faintly and dashed
      const fog = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.sigma + o.r);
      fog.addColorStop(0, 'rgba(255,255,255,0.45)');
      fog.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = fog;
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.sigma + o.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.setLineDash([4, 4]);
    } else ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
