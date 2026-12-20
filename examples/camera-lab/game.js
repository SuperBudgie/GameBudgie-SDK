import { instructions } from "./messages.js";
import { createGame, localeChain } from "./_sdk/index.js";

const manifest = await (await fetch("./game.json")).json();
let play, pause, dispose, localeChange;

await createGame({
  manifest,
  async onLoad(instance) {
    const scene = document.querySelector("#canvas"),
      ctx = scene.getContext("2d");
    const input = instance.input;
    let yaw = 0.5,
      pitch = 0.4,
      zoom = 1,
      locked = false,
      last = 0,
      raf = 0,
      offset = { x: 0, y: 0 },
      drag;
    const hint = document.querySelector("#hint");

    function updateHint() {
      const messages = localeChain(instance.locale)
        .map((tag) => instructions[tag])
        .find(Boolean);
      document.documentElement.lang = instance.locale;
      hint.textContent = locked ? messages.locked : messages.orbit;
    }

    localeChange = updateHint;
    updateHint();
    const vertices = [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ];
    const edges = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 4],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ];
    // In locked mode the game owns the drag and moves the model in screen space.
    scene.addEventListener("pointerdown", (e) => {
      if (locked) {
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        scene.setPointerCapture(e.pointerId);
      }
    });
    scene.addEventListener("pointermove", (e) => {
      if (drag?.id === e.pointerId) {
        offset.x += e.clientX - drag.x;
        offset.y += e.clientY - drag.y;
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
      scene.addEventListener(type, (e) => {
        if (drag?.id === e.pointerId) drag = undefined;
      });
    pause = () => {
      drag = undefined;
      cancelAnimationFrame(raf);
    };
    play = () => {
      last = 0;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    };
    dispose = () => cancelAnimationFrame(raf);

    /** Rotate a world vertex into camera space before applying perspective and the drag offset. */
    function project([x, y, z], w, h) {
      const xx = x * Math.cos(yaw) - z * Math.sin(yaw),
        zz = x * Math.sin(yaw) + z * Math.cos(yaw);
      const yy = y * Math.cos(pitch) - zz * Math.sin(pitch),
        depth = y * Math.sin(pitch) + zz * Math.cos(pitch);
      const scale = (Math.min(w, h) * 0.24 * zoom) / (1 + depth * 0.14);
      return [w / 2 + offset.x + xx * scale, h / 2 + offset.y + yy * scale];
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const w = scene.clientWidth,
        h = scene.clientHeight,
        dpr = Math.min(2, devicePixelRatio || 1);
      if (scene.width !== Math.round(w * dpr) || scene.height !== Math.round(h * dpr)) {
        scene.width = Math.round(w * dpr);
        scene.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!instance.paused) {
        const f = input.readFrame();
        if (f.actions.action1.pressed) {
          locked = !locked;
          updateHint();
          drag = undefined;
          input.camera.setEnabled(!locked);
        }
        if (f.actions.action2.pressed) {
          yaw = 0.5;
          pitch = 0.4;
          zoom = 1;
          offset = { x: 0, y: 0 };
        }
        if (!locked) {
          yaw += f.camera.rotateDelta.x + f.camera.rotateRate.x * dt;
          pitch += f.camera.rotateDelta.y + f.camera.rotateRate.y * dt;
          zoom *= Math.exp(f.camera.zoomDelta);
        }
        if (f.actions.action3.held) zoom *= Math.exp(dt);
        if (f.actions.action4.held) zoom *= Math.exp(-dt);
        zoom = Math.max(0.35, Math.min(2, zoom));
        pitch = Math.max(-1.5, Math.min(1.5, pitch));
        offset.x += f.movement.x * 120 * dt;
        offset.y += f.movement.y * 120 * dt;
      }
      ctx.fillStyle = "#152332";
      ctx.fillRect(0, 0, w, h);
      const points = vertices.map((v) => project(v, w, h));
      ctx.strokeStyle = locked ? "#ffcf70" : "#73d9e5";
      ctx.lineWidth = 3;
      for (const [a, b] of edges) {
        ctx.beginPath();
        ctx.moveTo(...points[a]);
        ctx.lineTo(...points[b]);
        ctx.stroke();
      }
      raf = requestAnimationFrame(frame);
    }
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
