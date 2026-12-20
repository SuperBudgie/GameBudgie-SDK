import test from "node:test";
import assert from "node:assert/strict";
import { start, update, objective, stars, beacon, radius, distance } from "../examples/starfall/world.js";

function step(s, { x = 0, y = 0, jump = false, light = false, zoom = 0, orbit = 0, rate = 0 } = {}) {
  update(
    s,
    {
      movement: { x, y },
      actions: { action1: { pressed: jump }, action2: { pressed: light } },
      camera: { rotateDelta: { x: orbit, y: 0 }, rotateRate: { x: rate, y: 0 }, zoomDelta: zoom },
    },
    1 / 60,
  );
}

test("Starfall moves relative to orbit and bounds the shoreline, tower and zoom", () => {
  const s = start();
  step(s, { orbit: Math.PI / 2, zoom: 50 });
  assert.equal(s.range, 4);
  step(s, { y: -1 });
  assert.ok(s.x > 0);
  assert.equal(s.z, 5);
  step(s, { zoom: -50, rate: 1 });
  assert.equal(s.range, 11);
  assert.ok(s.yaw < -Math.PI / 2);
  for (let i = 0; i < 300; i++) step(s, { y: -1 });
  assert.ok(Math.hypot(s.x, s.z) <= radius + 1e-6);
  const other = start();
  for (let i = 0; i < 300; i++) step(other, { y: -1 });
  assert.ok(distance(other, beacon) >= 1.349);
});

test("Starfall requires a jump and a separate interaction at the beacon", () => {
  const s = start();
  const moveTo = (p) => {
    s.x = p.x;
    s.z = p.z;
    step(s);
  };
  moveTo(beacon);
  step(s, { light: true });
  assert.equal(s.won, false);
  for (const star of stars) moveTo(star);
  assert.equal(s.collected.size, 2);
  moveTo(stars[1]);
  assert.equal(objective(s), "jump");
  step(s, { jump: true });
  const velocity = s.vy;
  step(s, { jump: true });
  assert.ok(s.vy < velocity);
  for (let i = 0; i < 60; i++) step(s);
  assert.equal(s.y, 0);
  assert.equal(objective(s), "approach");
  step(s, { light: true });
  assert.equal(s.won, false);
  moveTo(beacon);
  assert.equal(objective(s), "light");
  step(s, { light: true });
  assert.equal(s.won, true);
  const end = s.time;
  step(s);
  assert.equal(s.time, end);
  assert.equal(start().collected.size, 0);
});
