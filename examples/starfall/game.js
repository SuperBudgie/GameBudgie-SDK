import { createGame, localeChain, localizedGame } from "./_sdk/index.js";
import { messages } from "./messages.js";
import { start, update, objective, stars } from "./world.js";
import { createScene } from "./scene.js";

const manifest = await (await fetch("./game.json")).json();
let play, pause, dispose, localeChange;

await createGame({
  manifest,
  async onLoad(instance) {
    const root = document.querySelector("main"),
      canvas = document.querySelector("canvas");
    const status = document.querySelector("[role=status]"),
      output = document.querySelector("output");
    const key = document.querySelector("kbd"),
      guide = document.querySelector("aside");
    const dialog = document.querySelector("dialog"),
      replay = document.querySelector("button");
    const error = document.querySelector("#error"),
      arrow = document.querySelector("#arrow");
    const view = createScene(canvas);
    let state = start(),
      last = 0,
      raf = 0,
      previous = "";

    function hud() {
      const m = localeChain(instance.locale)
        .map((tag) => messages[tag])
        .find(Boolean);
      const game = localizedGame(manifest, instance.locale);
      document.documentElement.lang = instance.locale;
      document.title = game.title;
      if (!view) {
        error.hidden = false;
        error.textContent = m.unavailable;
        return;
      }
      const goal = objective(state);
      status.textContent = m[goal];
      key.hidden = goal !== "jump" && goal !== "light";
      key.textContent = goal === "jump" ? m.space : m.shift;
      output.textContent = "★ " + state.collected.size + " / " + stars.length;
      const [jump, light] = game.input.actions;
      guide.textContent = "WASD / ↑↓←→   ·   " + m.space + " " + jump + "   ·   " + m.shift + " " + light;
      replay.textContent = m.replay;
      dialog.querySelector("h1").textContent = m.won;
    }

    localeChange = hud;
    hud();
    if (view) {
      const input = instance.input;
      function frame(now) {
        const dt = Math.min(0.05, (now - (last || now)) / 1000);
        last = now;
        const controls = input.readFrame();
        // Continue drawing the finished scene but report victory only on the transition.
        const wasWon = state.won;
        update(state, controls, dt);
        const next = objective(state) + state.collected.size;
        if (next !== previous) {
          hud();
          previous = next;
        }
        const direction = view.draw(state, !state.won && (controls.movement.x || controls.movement.y));
        arrow.hidden = direction === undefined || state.won;
        if (!arrow.hidden)
          arrow.style.transform = "translate(-50%,-50%) rotate(" + direction + "rad) translateY(-22vmin)";
        if (!wasWon && state.won) {
          instance.reportResult({
            outcome: "win",
            score: stars.length,
            durationMs: Math.round(state.time * 1000),
          });
          dialog.showModal();
        }
        raf = requestAnimationFrame(frame);
      }
      root.dataset.paused = String(instance.paused);
      function resume() {
        root.dataset.paused = "false";
        last = 0;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      }
      dialog.addEventListener("cancel", (event) => event.preventDefault());
      replay.addEventListener("click", () => {
        if (instance.paused) return;
        dialog.close();

        state = start();
        input.cancel();
        root.focus({ preventScroll: true });
        hud();
      });
      pause = () => {
        root.dataset.paused = "true";
        cancelAnimationFrame(raf);
      };
      play = resume;
      dispose = () => {
        cancelAnimationFrame(raf);
        view.dispose();
      };
      view.draw(state, false);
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
