// Ground plane is XZ. The camera looks down -Z at yaw zero.
/** Ground position of the final interaction. */
export const beacon = { x: 0, z: -7 };

/** Collectibles use object identity as keys in the collected set. */
export const stars = [
  { x: -2.1, z: 2.45 },
  { x: 0, z: -1, high: true },
  { x: 1.7, z: -4 },
];

/** Maximum ground distance from the island center. */
export const radius = 9;

/** Create an independent run with no collected stars. */
export function start() {
  return {
    x: 0,
    y: 0,
    z: 5,
    vy: 0,
    facing: 0,
    yaw: 0,
    pitch: 0.3,
    range: 7.6,
    collected: new Set(),
    won: false,
    time: 0,
    stride: 0,
  };
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/** Measure horizontal distance independently of jump height. */
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Choose the HUD message key using the same range test as the final interaction. */
export function objective(s) {
  if (s.won) return "won";
  if (s.collected.size === stars.length) return distance(s, beacon) <= 2.5 ? "light" : "approach";
  return stars.some((p) => p.high && !s.collected.has(p) && distance(s, p) < 2.2) ? "jump" : "collect";
}

function exclude(s, center, r) {
  const d = distance(s, center);
  if (d >= r) return;
  s.x = center.x + (d ? (s.x - center.x) / d : 0) * r;
  s.z = center.z + (d ? (s.z - center.z) / d : 1) * r;
}

/**
 * Advance one simulation step without depending on the renderer.
 *
 * @param s - Run state to mutate.
 * @param input - Snapshot consumed once for this update.
 * @param dt - Elapsed simulation time in seconds.
 */
export function update(s, input, dt) {
  const { movement, camera, actions } = input;
  if (s.won) return;
  s.time += dt;
  s.yaw -= camera.rotateDelta.x + camera.rotateRate.x * dt;
  s.pitch = clamp(s.pitch + camera.rotateDelta.y + camera.rotateRate.y * dt, 0.21, 1.15);
  s.range = clamp(s.range * Math.exp(-camera.zoomDelta), 4, 11);
  const cos = Math.cos(s.yaw),
    sin = Math.sin(s.yaw);
  // Rotate movement into the camera basis so forward follows the current view.
  const dx = movement.x * cos + movement.y * sin,
    dz = movement.y * cos - movement.x * sin;
  if (dx || dz) {
    s.facing = Math.atan2(-dx, -dz);
    s.stride += Math.hypot(dx, dz) * dt * 12;
  }
  s.x += dx * dt * 4.6;
  s.z += dz * dt * 4.6;
  // Scale both coordinates together to preserve the direction at the circular shoreline.
  const limit = Math.max(1, Math.hypot(s.x, s.z) / radius);
  s.x /= limit;
  s.z /= limit;
  exclude(s, beacon, 1.35);
  if (actions.action1.pressed && s.y === 0) s.vy = 7;
  s.vy -= 16 * dt;
  s.y = Math.max(0, s.y + s.vy * dt);
  if (s.y === 0) s.vy = 0;
  for (const p of stars) {
    if (distance(s, p) < 1.05 && (!p.high || s.y > 0.72)) s.collected.add(p);
  }
  if (actions.action2.pressed && objective(s) === "light") s.won = true;
}
