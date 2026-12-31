import workshop from "../assets/companion/workshop.webp";
import { loadBudgie } from "./budgie.js";
import { renderPlane } from "./plane.js";

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
type Point = { x: number; y: number };

/** Mount a self-contained scene only for the lifetime of the visible fallback slot. */
export async function mountCompanion(panel: HTMLButtonElement, signal: AbortSignal) {
  const model = document.createElement("canvas");
  // Bound the companion's GPU cost independently of the main game.
  model.height = Math.min(960, Math.round(panel.clientHeight * devicePixelRatio));
  model.width = Math.round((model.height * 2) / 3);
  const gl = model.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl || !window.DecompressionStream) return;
  signal.addEventListener("abort", () => gl.getExtension("WEBGL_lose_context")?.loseContext(), {
    once: true,
  });
  const drawing = await loadBudgie(gl, signal);
  if (!drawing || signal.aborted) return;
  const pose = drawing;
  const flight = document.createElement("canvas");
  // The stage is 16:9 and spans seven tenths of the shell. Preserve the
  // model's 2:3 camera gate while allowing the plane to reach both edges.
  const width = (((540 * 16) / 9) * 3) / 7,
    margin = (width - 360) / 2;
  flight.width = Math.round(width * 2);
  flight.height = 1080;
  const ctx = flight.getContext("2d")!;
  ctx.scale(2, 2);
  ctx.translate(margin, 0);
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 240;
  const sc = sprite.getContext("2d")!,
    img = sc.createImageData(240, 240),
    draw = renderPlane(img.data, 240, 240);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let flightUntil = 0,
    active = false,
    raf = 0,
    last = -100,
    x = 110,
    y = 111,
    tx = x,
    ty = y,
    angle = -0.88,
    boost = -2000;
  let gazeX = -0.48,
    gazeY = 0.83,
    visited = false,
    size = 184,
    pitch = 0.12,
    roll = 0,
    spin = 0.32;
  let bank = gazeX,
    lift = gazeY,
    blinkTime = 232,
    blinkTimer: number | undefined;
  const trail: (Point & { now: number })[] = [],
    stars: (Point & { a: number })[] = [];
  function wake() {
    if (!raf && !signal.aborted && !document.hidden) raf = requestAnimationFrame(tick);
  }
  // A timer wakes the renderer briefly instead of holding a frame loop open at rest.
  function blinkLater() {
    if (blinkTimer || document.hidden || calm.matches) return;
    blinkTimer = window.setTimeout(
      () => {
        blinkTimer = undefined;
        if (!signal.aborted && !document.hidden && !calm.matches && performance.now() > flightUntil) {
          blinkTime = 0;
        }
        wake();
      },
      3100 + Math.random() * 4200,
    );
  }
  function tick(now: number) {
    raf = 0;
    if (signal.aborted || document.hidden) return;
    if (now - last < 32 && !calm.matches) {
      wake();
      return;
    }
    const dt = Math.min(95, now - last);
    last = now;
    const t = now * 0.001,
      age = now - boost,
      burst = !calm.matches && age < 850,
      move = !calm.matches;
    const dx = tx - x,
      dy = ty - y,
      blend = move ? 1 - Math.exp(-dt / 44) : 1;
    x += dx * blend;
    y += dy * blend;

    // Render the parked pose in one frame. Easing starts with the first user gesture.
    const follow = visited && move ? 1 - Math.exp(-dt / 115) : 1;
    const lookX = clamp((x - 180) / 147, -1, 1),
      lookY = clamp((280 - y) / 198, -0.9, 1);
    gazeX += (lookX - gazeX) * follow;
    gazeY += (lookY - gazeY) * follow;
    if (active) {
      angle += (clamp(dx * 0.018 + (x - 180) * 0.0075, -1.1, 1.1) - angle) * follow;
      pitch += (clamp(dy * 0.009 - 0.12, -0.38, 0.34) - pitch) * follow;
      roll += (clamp(-dy * 0.013, -0.55, 0.55) - roll) * follow;
      if (move && now < flightUntil) spin = t;
      // Leave the face readable when the pointer crosses it.
      const distance = Math.hypot(x - 180, y - 278);
      size += (86 + 46 * clamp((distance - 48) / 88, 0, 1) - size) * follow;
    }
    ctx.clearRect(-margin, 0, width, 540);
    if (!visited) {
      ctx.save();
      ctx.translate(x, y);
      const grad = ctx.createLinearGradient(50, 10, 50, 123);
      grad.addColorStop(0, "#ffc448");
      grad.addColorStop(1, "#ffb12b00");
      ctx.strokeStyle = grad;
      ctx.shadowColor = "#ff9900";
      ctx.shadowBlur = 9;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(41, 12);
      ctx.bezierCurveTo(225, 60, 101, 85, 57, 63);
      ctx.stroke();
      ctx.restore();
    }
    const jump = move && burst ? Math.sin((age / 850) * Math.PI) : 0;
    const grip = visited && move ? 1 - Math.exp(-dt / 155) : 1;
    bank += (clamp(lookX * 0.84 + dx * 0.008, -1, 1) - bank) * grip;
    lift += (clamp(lookY * 0.79 - dy * 0.01, -1, 1) - lift) * grip;
    // Slow frames must still show the eyelids closing and reopening.
    blinkTime = move ? Math.min(232, blinkTime + Math.min(dt, 48)) : 232;
    const blinking = blinkTime < 232;
    const blink = blinking ? Math.min(1, blinkTime / 83, (232 - blinkTime) / 126) : 0;
    const tap = move && age < 260 ? Math.sin((Math.max(0, age) / 260) * Math.PI) : 0;
    pose(gazeX, gazeY, jump, blink, bank, lift, tap);
    const steering = Math.abs(bank - lookX * 0.84) + Math.abs(lift - lookY * 0.79) > 0.004;
    const rest = Math.abs(lookX - gazeX) + Math.abs(lookY - gazeY) < 0.003;
    if (move && active && Math.abs(dx) + Math.abs(dy) > 1) trail.push({ x, y, now });
    while (trail.length && now - trail[0]!.now > 530) trail.shift();
    for (const p of trail) {
      const a = 1 - (now - p.now) / 530;
      ctx.fillStyle = "rgba(255,211,99," + a + ")";
      ctx.beginPath();
      ctx.arc(p.x, p.y + 8 * (1 - a), 2 * a, 0, 7);
      ctx.fill();
    }
    draw(angle, pitch, roll, spin);
    sc.putImageData(img, 0, 0);
    ctx.save();
    ctx.shadowColor = "#23090070";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
    ctx.restore();
    if (burst)
      for (const s of stars) {
        const f = age / 850,
          d = move ? 20 + f * 74 : 36;
        ctx.save();
        ctx.translate(s.x + d * Math.cos(s.a), s.y + d * Math.sin(s.a));
        ctx.scale(1 - f, 1 - f);
        ctx.fillStyle = "#ffde71";
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const radius = i % 2 ? 1.8 : 6;
          ctx.lineTo(radius * Math.cos(i * 0.7854), radius * Math.sin(i * 0.7854));
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    if (
      blinking ||
      burst ||
      trail.length ||
      (move && ((active && now < flightUntil) || steering || !rest || Math.abs(dx) + Math.abs(dy) > 0.1))
    )
      wake();
    else blinkLater();
  }

  function steer(px: number, py: number) {
    tx = clamp(px, 48 - margin, 312 + margin);
    ty = clamp(py, 45, 491);
    visited = true;
    flightUntil = performance.now() + 700;
    active = true;
    wake();
  }
  function park() {
    active = false;
    wake();
  }
  panel.addEventListener(
    "pointermove",
    (event) => {
      const r = panel.getBoundingClientRect();
      steer(
        (width * (event.clientX - r.left)) / r.width - margin,
        (540 * (event.clientY - r.top)) / r.height,
      );
    },
    { signal },
  );
  panel.addEventListener("pointerdown", (event) => event.preventDefault(), { signal });
  panel.addEventListener("pointerleave", park, { signal });
  panel.addEventListener("pointercancel", park, { signal });
  panel.addEventListener(
    "keydown",
    (event) => {
      const delta: Record<string, [number, number]> = {
        ArrowLeft: [-24, 0],
        ArrowRight: [24, 0],
        ArrowUp: [0, -24],
        ArrowDown: [0, 24],
      };
      const step = delta[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      steer(tx + step[0], ty + step[1]);
    },
    { signal },
  );
  panel.addEventListener(
    "click",
    () => {
      boost = performance.now();
      flightUntil = boost + 850;
      stars.length = 0;
      for (let i = 0; i < 14; i++) stars.push({ x: tx, y: ty, a: (i * 2 * Math.PI) / 14 });
      wake();
    },
    { signal },
  );
  panel.addEventListener("blur", park, { signal });
  window.addEventListener("blur", park, { signal });
  calm.addEventListener("change", wake, { signal });
  signal.addEventListener(
    "abort",
    () => {
      cancelAnimationFrame(raf);
      clearTimeout(blinkTimer);
      panel.replaceChildren();
      panel.style.removeProperty("background-image");
      panel.disabled = true;
    },
    { once: true },
  );
  const brand = document.createElement("strong");
  brand.dir = "ltr";
  const suffix = document.createElement("b");
  suffix.textContent = "Budgie";
  brand.append("Game", suffix);
  const room = new Image();
  room.src = workshop;
  await room.decode();
  if (signal.aborted || gl.isContextLost()) return;
  panel.style.backgroundImage = "url(" + workshop + ")";
  panel.append(model, flight, brand);
  panel.disabled = false;
  wake();
}
