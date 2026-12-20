import * as THREE from "./vendor/three.module.js";
import { createGame, localeChain, localizedGame } from "./_sdk/index.js";
import { messages } from "./messages.js";

const manifest = await (await fetch("./game.json")).json();
let play, pause, dispose, localeChange;

await createGame({
  manifest,
  async onLoad(instance) {
    const root = document.querySelector("main"),
      surface = document.querySelector("#canvas"),
      status = document.querySelector("[role=status]"),
      replay = document.querySelector("button");

    function createRenderer() {
      const canvas = document.createElement("canvas");
      try {
        const context = canvas.getContext("webgl2", { antialias: true });
        return context ? new THREE.WebGLRenderer({ canvas, context, antialias: true }) : null;
      } catch {
        return null;
      }
    }

    function localizedHud() {
      document.title = localizedGame(manifest, instance.locale).title;
      document.documentElement.lang = instance.locale;
      return (
        localeChain(instance.locale)
          .map((t) => messages[t])
          .find(Boolean) ?? messages.en
      );
    }

    const renderer = createRenderer();
    if (renderer) {
      start(renderer);
    } else {
      // Let the host remove its loading overlay even on unsupported devices.
      const unavailable = () => {
        const [, , , fallback] = localizedHud();
        status.textContent = fallback;
      };
      unavailable();
      localeChange = unavailable;
    }

    function start(renderer) {
      surface.append(renderer.domElement);
      const input = instance.input;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x182b36);
      const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x536779, 2));
      const light = new THREE.DirectionalLight(0xffffff, 2);
      light.position.set(4, 9, 5);
      scene.add(light);
      function box(w, h, d, color, x, y, z, parent = scene) {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, d),
          new THREE.MeshStandardMaterial({ color }),
        );
        mesh.position.set(x, y, z);
        parent.add(mesh);
        return mesh;
      }
      box(14, 0.2, 14, 0x354750, 0, -0.1, 0);
      box(2.5, 0.025, 4, 0x328765, 0, 0.015, -4);
      for (const x of [-3, 3]) box(2, 1, 3, 0x8298aa, x, 0.5, -4);
      const car = new THREE.Group();
      scene.add(car);
      box(1.3, 0.55, 2.3, 0x48c9ee, 0, 0.45, 0, car);
      box(1.05, 0.45, 1.1, 0x163d58, 0, 0.9, 0.15, car);
      for (const x of [-0.7, 0.7])
        for (const z of [-0.7, 0.7]) box(0.22, 0.45, 0.45, 0x151b22, x, 0.25, z, car);
      let yaw,
        pitch,
        distance,
        speed,
        heading,
        won,
        last = 0,
        raf = 0;
      function hud() {
        const [instructions, victory, replayLabel] = localizedHud();
        status.textContent = won ? victory : instructions;
        replay.textContent = replayLabel;
        replay.hidden = !won;
      }
      let width, height, pixelRatio, baseYaw, rangeScale;
      function center() {
        yaw = 0;
        pitch = 0.8;
        distance = 15;
      }
      function reset() {
        car.position.set(0, 0, 4);
        heading = 0;
        speed = 0;
        won = false;
        center();
        hud();
      }
      function draw() {
        const w = Math.max(1, surface.clientWidth),
          h = Math.max(1, surface.clientHeight);
        const ratio = Math.min(2, devicePixelRatio || 1);
        if (width !== w || height !== h || pixelRatio !== ratio) {
          width = w;
          height = h;
          pixelRatio = ratio;
          renderer.setDrawingBufferSize(w, h, ratio);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          // Look straight down the lane on narrow displays. Preserve user orbit
          // and zoom offsets across rotation and changes to the host toolbar.
          baseYaw = 0.65 * THREE.MathUtils.smoothstep(camera.aspect, 0.65, 1.2);
          rangeScale = Math.max(1, 0.68 / camera.aspect);
        }
        car.rotation.y = heading;
        const angle = baseYaw + yaw,
          range = distance * rangeScale;
        camera.position.set(
          Math.sin(angle) * Math.cos(pitch) * range,
          Math.sin(pitch) * range,
          Math.cos(angle) * Math.cos(pitch) * range,
        );
        camera.lookAt(0, 0, 0);
        renderer.render(scene, camera);
        root.dataset.yaw = String(angle);
        root.dataset.distance = String(range);
        root.dataset.z = String(car.position.z);
      }
      function frame(now) {
        const dt = Math.min(0.05, (now - (last || now)) / 1000);
        last = now;
        const f = input.readFrame(),
          c = f.camera;
        if (f.actions.action2.pressed) {
          center();
        } else {
          // A rightward drag moves the scene. Looking right with the stick decreases orbit yaw.
          yaw += c.rotateDelta.x - c.rotateRate.x * dt;
          pitch = Math.max(0.25, Math.min(1.45, pitch + c.rotateDelta.y + c.rotateRate.y * dt));
          distance = Math.max(10, Math.min(24, distance * Math.exp(-c.zoomDelta)));
        }
        if (!won) {
          speed = Math.max(
            -2,
            Math.min(3, (speed - f.movement.y * 5 * dt) * Math.exp(-(f.actions.action1.held ? 9 : 1.5) * dt)),
          );
          heading -= f.movement.x * speed * dt * 0.8;
          const x = car.position.x - Math.sin(heading) * speed * dt,
            z = car.position.z - Math.cos(heading) * speed * dt;
          const blocked =
            Math.abs(x) > 6 ||
            Math.abs(z) > 5.8 ||
            [-3, 3].some((p) => Math.abs(x - p) < 1.85 && Math.abs(z + 4) < 2.8);
          if (blocked) speed = 0;
          else {
            car.position.x = x;
            car.position.z = z;
          }
          if (
            Math.abs(x) < 0.5 &&
            Math.abs(z + 4) < 0.65 &&
            Math.abs(speed) < 0.15 &&
            Math.abs(Math.sin(heading)) < 0.15 &&
            !blocked
          ) {
            won = true;
            speed = 0;
            hud();

            instance.reportResult({ outcome: "win", score: 1 });
          }
        }
        draw();
        raf = requestAnimationFrame(frame);
      }
      replay.addEventListener("click", () => {
        if (instance.paused) return;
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
      dispose = () => {
        cancelAnimationFrame(raf);
        scene.traverse((o) => {
          o.geometry?.dispose();
          o.material?.dispose();
        });
        renderer.dispose();
      };
      reset();
      draw();
      root.dataset.paused = String(instance.paused);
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
