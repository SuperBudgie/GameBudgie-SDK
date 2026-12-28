import type { Vector2 } from "../protocol.js";

/** Map a pointer to the unit circle, snapping a D-pad to one cardinal direction. */
export function direction(el: HTMLElement, e: PointerEvent, digital: boolean): Vector2 {
  const rect = el.getBoundingClientRect();
  const radius = Math.max(1, rect.width * 0.32);
  const x = (e.clientX - rect.left - rect.width / 2) / radius;
  const y = (e.clientY - rect.top - rect.height / 2) / radius;
  const length = Math.hypot(x, y);
  if (length < 0.12) return { x: 0, y: 0 };
  if (digital) return Math.abs(x) >= Math.abs(y) ? { x: Math.sign(x), y: 0 } : { x: 0, y: Math.sign(y) };
  const scale = Math.max(1, length);
  return { x: x / scale, y: y / scale };
}
