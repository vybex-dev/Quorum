import { agentAt } from './field.js';
import { levelToValue } from './config.js';

export const DT = 1 / 60;
const BASE_GRAVITY = 600;
const MAX_SPEED = 2000;

export function createObjects(count, { width, height }, rng) {
  return Array.from({ length: count }, () => {
    const r = rng.range(10, 22);
    return {
      x: rng.range(r, width - r), y: rng.range(r, height / 2),
      vx: rng.range(-300, 300), vy: rng.range(-100, 100),
      r, m: r * r,
    };
  });
}

export function stepPhysics(world) {
  const { objects, field, laws, agents } = world;
  const { width, height } = world.config.world;
  for (const o of objects) {
    const a = agentAt(field, o.x, o.y);
    const g = levelToValue(laws[0], agents.committed[0][a]) * BASE_GRAVITY;
    const damp = 1 - levelToValue(laws[1], agents.committed[1][a]) * DT;
    o.vy += g * DT;
    o.vx *= damp;
    o.vy *= damp;
    const speed = Math.sqrt(o.vx * o.vx + o.vy * o.vy);
    if (speed > MAX_SPEED) { o.vx *= MAX_SPEED / speed; o.vy *= MAX_SPEED / speed; }
    o.x += o.vx * DT;
    o.y += o.vy * DT;
  }
  for (let i = 0; i < objects.length; i++) {
    for (let j = i + 1; j < objects.length; j++) collide(objects[i], objects[j]);
  }
  for (const o of objects) {
    if (o.x < o.r) { o.x = o.r; o.vx = Math.abs(o.vx); }
    if (o.x > width - o.r) { o.x = width - o.r; o.vx = -Math.abs(o.vx); }
    if (o.y < o.r) { o.y = o.r; o.vy = Math.abs(o.vy); }
    if (o.y > height - o.r) { o.y = height - o.r; o.vy = -Math.abs(o.vy); }
  }
}

function collide(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min || d2 === 0) return;
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
  const push = (min - d) / (a.m + b.m);
  a.x -= nx * push * b.m; a.y -= ny * push * b.m;
  b.x += nx * push * a.m; b.y += ny * push * a.m;
  const approach = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (approach >= 0) return;
  const j = (-2 * approach) / (1 / a.m + 1 / b.m);
  a.vx -= (j / a.m) * nx; a.vy -= (j / a.m) * ny;
  b.vx += (j / b.m) * nx; b.vy += (j / b.m) * ny;
}
