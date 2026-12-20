import { createGame, localeChain, localizedGame } from "./_sdk/index.js";
import { messages } from "./messages.js";

const manifest = await (await fetch("./game.json")).json();
let play, pause, dispose, localeChange;

await createGame({
  manifest,
  async onLoad(instance) {
    const scene = document.querySelector("#canvas");
    const map = document.querySelector("#map"),
      replay = document.querySelector("button");
    const input = instance.input;
    let selected,
      won = false,
      zoom = 1,
      panX = 0,
      panY = 0,
      last = 0,
      raf;

    // World coordinates are fractions of the map, independent of viewport size.
    function place(el, p) {
      el.style.left = p.x * 100 + "%";
      el.style.top = p.y * 100 + "%";
    }

    function icon(kind, label = "") {
      const el = document.createElement("i");
      el.className = kind;
      el.textContent = label;
      map.append(el);
      return el;
    }

    const units = ["A", "B"].map((label, i) => {
      const y = i ? 0.59 : 0.39;
      const pad = icon("pad", label),
        goal = { x: 0.61, y };
      place(pad, goal);
      return { pad, goal, start: { x: 0.39, y }, marker: icon("marker"), token: icon("unit", label) };
    });

    function hud() {
      const [choose, move, complete, again] =
        localeChain(instance.locale)
          .map((tag) => messages[tag])
          .find(Boolean) ?? messages.en;
      document.title = localizedGame(manifest, instance.locale).title;
      document.documentElement.lang = instance.locale;
      document.querySelector("[role=status]").textContent = won ? complete : selected ? move : choose;
      document.querySelector("output").textContent = units.filter((u) => u.linked).length + " / 2";
      replay.hidden = !won;
      replay.textContent = again;
      for (const u of units) {
        u.token.classList.toggle("selected", selected === u);
        u.token.style.zIndex = selected === u ? "1" : "";
        u.pad.classList.toggle("online", u.linked);
      }
    }

    function center() {
      zoom = 1;
      panX = panY = 0;
      map.style.transform = "none";
    }

    function reset() {
      selected = null;
      won = false;
      for (const u of units) {
        u.position = { ...u.start };
        u.target = null;
        // Snapping stores the actual goal object. Nearby free moves must not count.
        u.linked = false;
        u.marker.hidden = true;
        place(u.token, u.position);
      }
      center();
      hud();
    }

    function distance(a, b, rect) {
      return Math.hypot((a.x - b.x) * rect.width, (a.y - b.y) * rect.height);
    }

    input.addEventListener("tap", ({ detail }) => {
      if (won || instance.paused) return;
      const view = scene.getBoundingClientRect(),
        rect = map.getBoundingClientRect();
      // Convert scene-local taps to map fractions using the transformed bounds.
      const point = {
        x: (detail.x + view.left - rect.left) / rect.width,
        y: (detail.y + view.top - rect.top) / rect.height,
      };
      const hits = units
        .filter((u) => distance(point, u.position, rect) < 26 * zoom)
        .sort((a, b) => distance(point, a.position, rect) - distance(point, b.position, rect));
      if (hits.length) {
        // Repeated taps cycle through overlapping drones, starting with the nearest.
        const index = hits.indexOf(selected);
        selected = hits.length === 1 && index === 0 ? null : hits[(index + 1) % hits.length];
      } else if (selected) {
        const u = selected;
        // On short maps the hit areas overlap. Prefer the nearest pad,
        // breaking an exact tie in favor of the selected drone.
        const ownDistance = distance(point, u.goal, rect);
        const radius = 36 * zoom;
        if (
          units.some(
            (other) => other !== u && distance(point, other.goal, rect) < Math.min(radius, ownDistance),
          )
        )
          return;
        const target =
          ownDistance < radius
            ? u.goal
            : { x: Math.max(0, Math.min(1, point.x)), y: Math.max(0, Math.min(1, point.y)) };
        u.target = target;
        u.linked = false;
        place(u.marker, target);
        u.marker.hidden = false;
        selected = null;
      }
      hud();
    });

    function advance(u, dt) {
      if (!u.target) return;
      const d = distance(u.position, u.target, { width: map.offsetWidth, height: map.offsetHeight });
      const step = Math.min(1, (dt * 260) / Math.max(0.001, d));
      for (const axis of ["x", "y"]) u.position[axis] += (u.target[axis] - u.position[axis]) * step;
      place(u.token, u.position);
      if (step === 1) {
        u.linked = u.target === u.goal;
        u.target = null;
        u.marker.hidden = true;
        won = units.every((unit) => unit.linked);
        if (won) {
          selected = null;

          instance.reportResult({ outcome: "win", score: 2 });
        }
        hud();
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const { camera, actions } = input.readFrame();
      if (actions.action1.pressed) center();
      zoom = Math.max(0.8, Math.min(1.6, zoom * Math.exp(camera.zoomDelta)));
      const bound = (v) => Math.max(0.5 - zoom, Math.min(zoom - 0.5, v));
      // Drag moves the content directly. Steering the view moves content in the opposite direction.
      panX = bound(panX + camera.panDelta.x - dt * camera.panRate.x);
      panY = bound(panY + camera.panDelta.y - dt * camera.panRate.y);
      map.style.transform = "translate(" + panX * 50 + "%," + panY * 50 + "%) scale(" + zoom + ")";
      for (const u of units) advance(u, dt);
      raf = requestAnimationFrame(frame);
    }

    replay.addEventListener("click", reset);
    localeChange = hud;
    pause = () => cancelAnimationFrame(raf);
    play = () => {
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    dispose = () => cancelAnimationFrame(raf);
    reset();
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
