// The balls. Each ball obeys the five laws as committed by the agent that rules the cell it is in:
// gravity strength and direction accelerate it, friction slows it, the speed limit caps it. Where persistence is off and
// nobody is watching, a ball dissolves into a growing fog of possible positions and snaps back when observed.
// Balls never influence votes; they exist so the laws are visible.
import { agentAt, cellAt } from './field.js';
import { levelToValue, LAW } from './config.js';

export const DT = 1 / 60;
const BASE_GRAVITY = 600;

// Superposition (the persistence law). `fog` is the variance of an unobserved object's position, 0 when it is a normal object.
const FOG_START = 100; // units², a standard deviation of 10
const FOG_RATE = 1500; // units² per second
const FOG_MAX = 90000; // standard deviation 300

export function createObjects(count, { width, height }, rng) {
  return Array.from({ length: count }, () => {
    const r = rng.range(10, 22);
    return {
      x: rng.range(r, width - r), y: rng.range(r, height / 2),
      vx: rng.range(-300, 300), vy: rng.range(-100, 100),
      r, m: r * r, fog: 0,
    };
  });
}

export function stepPhysics(world) {
  const { objects, field, laws, agents } = world;
  const { width, height } = world.config.world;
  const value = (law, a) => levelToValue(laws[law], agents.committed[law][a]);
  for (const o of objects) {
    const a = agentAt(field, o.x, o.y);
    const g = value(LAW.gravity_strength, a) * BASE_GRAVITY;
    const theta = (value(LAW.gravity_angle, a) * Math.PI) / 180; // 0 = down, then clockwise on screen
    const damp = 1 - value(LAW.friction, a) * DT;
    o.vx += Math.sin(theta) * g * DT;
    o.vy += Math.cos(theta) * g * DT;
    o.vx *= damp;
    o.vy *= damp;
    const limit = value(LAW.speed_limit, a);
    const speed = Math.sqrt(o.vx * o.vx + o.vy * o.vy);
    if (speed > limit) { o.vx *= limit / speed; o.vy *= limit / speed; }
    o.x += o.vx * DT;
    o.y += o.vy * DT;
  }
  // A superposed object is a blur of possible positions: it neither hits nor is hit.
  for (let i = 0; i < objects.length; i++) {
    if (objects[i].fog > 0) continue;
    for (let j = i + 1; j < objects.length; j++) if (objects[j].fog === 0) collide(objects[i], objects[j]);
  }
  for (const o of objects) {
    if (o.x < o.r) { o.x = o.r; o.vx = Math.abs(o.vx); }
    if (o.x > width - o.r) { o.x = width - o.r; o.vx = -Math.abs(o.vx); }
    if (o.y < o.r) { o.y = o.r; o.vy = Math.abs(o.vy); }
    if (o.y > height - o.r) { o.y = height - o.r; o.vy = -Math.abs(o.vy); }
  }
  for (const o of objects) observe(world, o);
}

// Persistence law. Where it is off and nobody is watching, an object dissolves into a growing fog.
// Being watched, or the law flipping back on, collapses it to one position sampled from that fog.
function observe(world, o) {
  const { field, agents, laws } = world;
  const cell = cellAt(field, o.x, o.y);
  const persists = agents.committed[LAW.persistence][field.owner[cell]] === laws[LAW.persistence].levels - 1;
  const watched = field.observed[cell] === 1;
  if (o.fog === 0) {
    if (!persists && !watched) o.fog = FOG_START;
  } else if (persists || watched) {
    collapse(world, o);
  } else {
    o.fog = Math.min(FOG_MAX, o.fog + FOG_RATE * DT);
  }
}

function gauss(rng) {
  return Math.sqrt(-2 * Math.log(1 - rng.float())) * Math.cos(2 * Math.PI * rng.float());
}

export function collapse(world, o) {
  const { width, height } = world.config.world;
  const sd = Math.sqrt(o.fog);
  const dx = gauss(world.physicsRng) * sd, dy = gauss(world.physicsRng) * sd;
  o.x = Math.min(width - o.r, Math.max(o.r, o.x + dx));
  o.y = Math.min(height - o.r, Math.max(o.r, o.y + dy));
  o.fog = 0;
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
