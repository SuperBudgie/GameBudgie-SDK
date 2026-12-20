import { createGame, localeChain, localizedGame } from "./_sdk/index.js";
import { messages } from "./messages.js";
import { stepCar } from "./physics.js";

const manifest = await (await fetch("./game.json")).json();
let play, pause, dispose, localeChange;

await createGame({
  manifest,
  async onLoad(instance) {
    const root = document.querySelector("main"),
      canvas = document.querySelector("canvas"),
      ctx = canvas.getContext("2d");
    const input = instance.input,
      status = document.querySelector("[role=status]"),
      output = document.querySelector("output"),
      replay = document.querySelector("button");

    const gates = [
      { x: 0.72, y: 0.5 },
      { x: 0.72, y: 0.24 },
      { x: 0.28, y: 0.24 },
      { x: 0.28, y: 0.5 },
    ];
    let car,
      next,
      won,
      last = 0,
      raf = 0;

    function hud() {
      const [instructions, victory, replayLabel] =
        localeChain(instance.locale)
          .map((t) => messages[t])
          .find(Boolean) ?? messages.en;
      document.title = localizedGame(manifest, instance.locale).title;
      document.documentElement.lang = instance.locale;
      status.textContent = won ? victory : instructions;
      replay.textContent = replayLabel;
      replay.hidden = !won;
      output.textContent = next + " / " + gates.length;
    }

    function reset() {
      car = { x: 0.28, y: 0.5, angle: 0, speed: 0 };
      next = 0;
      won = false;
      hud();
    }

    function draw() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        dpr = Math.min(2, devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#173d36";
      ctx.fillRect(0, 0, w, h);
      // Use one scale for both axes so turning and gate distances match the simulation.
      const size = Math.min(w, h) * 0.68,
        ox = (w - size) / 2,
        oy = (h - size) / 2;
      ctx.fillStyle = "#26343d";
      ctx.fillRect(ox, oy, size, size);
      ctx.strokeStyle = "#a1b8b4";
      ctx.strokeRect(ox, oy, size, size);
      for (const [i, g] of gates.entries()) {
        ctx.fillStyle = i < next ? "#45d6a0" : i === next ? "#ffce63" : "#81908e";
        ctx.beginPath();
        ctx.arc(ox + g.x * size, oy + g.y * size, Math.max(9, size * 0.045), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#15232b";
        ctx.textAlign = "center";
        ctx.font = "bold 12px system-ui";
        ctx.fillText(String(i + 1), ox + g.x * size, oy + g.y * size + 4);
      }
      ctx.save();
      ctx.translate(ox + car.x * size, oy + car.y * size);
      ctx.rotate(car.angle);
      ctx.fillStyle = "#66dfff";
      ctx.fillRect(-12, -7, 24, 14);
      ctx.fillStyle = "#153c55";
      ctx.fillRect(1, -5, 6, 10);
      ctx.restore();
      canvas.dataset.x = String(car.x);
      canvas.dataset.y = String(car.y);
      canvas.dataset.speed = String(car.speed);
      canvas.dataset.angle = String(car.angle);
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const state = input.readFrame();
      if (!won) {
        stepCar(car, state, dt);
        const g = gates[next];
        if (Math.hypot(car.x - g.x, car.y - g.y) < 0.055) {
          next++;
          won = next === gates.length;
          if (won) {
            car.speed = 0;

            instance.reportResult({ outcome: "win", score: next });
          }
          hud();
        }
      }
      draw();
      raf = requestAnimationFrame(frame);
    }

    replay.addEventListener("click", () => {
      if (instance.paused) return;
      // Move focus before hiding the Replay button so keyboard input stays in the game.
      root.focus({ preventScroll: true });
      input.cancel();
      reset();
      draw();
    });
    localeChange = hud;
    pause = () => {
      cancelAnimationFrame(raf);
      root.dataset.paused = "true";
    };
    play = () => {
      root.dataset.paused = "false";
      last = 0;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    };
    dispose = () => cancelAnimationFrame(raf);
    reset();
    draw();
    root.dataset.paused = String(instance.paused);
  },
  onPlay() {
    play?.();
  },
  onPause() {
    pause?.();
  },
  onDispose() {
    dispose?.();
  },
  onLocaleChange() {
    localeChange?.();
  },
  onVolumeChange() {
    /* This example has no audio. */
  },
});
