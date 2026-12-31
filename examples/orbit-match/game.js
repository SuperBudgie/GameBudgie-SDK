import { createGame, localeChain } from "./_sdk/index.js";
import { messages } from "./messages.js";

const manifest = await (await fetch("./game.json")).json();
let play, pause, dispose, localeChange;

await createGame({
  manifest,
  async onLoad(instance) {
    const scene = document.querySelector("#scene");
    const board = document.querySelector("#board"),
      reset = document.querySelector("button");
    const input = instance.input;
    const life = new AbortController(),
      options = { signal: life.signal };
    let selected,
      drag,
      count = 0,
      scale = 1,
      x = 0,
      y = 0,
      raf,
      last = 0;

    function position(el, left, top) {
      el.style.left = left + "%";
      el.style.top = top + "%";
    }

    function disc(kind, index, symbol, color, column) {
      const el = document.createElement("div");
      el.className = kind;
      el.dataset.id = String(index);
      el.style.color = color;
      const label = document.createElement("span");
      label.textContent = symbol;
      el.append(label);
      position(el, 20 + 30 * column, kind === "slot" ? 24 : 76);
      board.append(el);
      return el;
    }

    const pieces = [
      ["★", "#ffbe64"],
      ["◆", "#61e1ce"],
      ["●", "#c5a1ff"],
    ].map(([symbol, color], i) => ({
      slot: disc("slot", i, symbol, color, i),
      token: disc("piece", i, symbol, color, (i + 1) % 3),
    }));

    function render() {
      const [title, choose, move, win, again] = localeChain(instance.locale)
        .map((tag) => messages[tag])
        .find(Boolean);
      document.documentElement.lang = instance.locale;
      document.title = document.querySelector("strong").textContent = title;
      document.querySelector("output").textContent = count + " / 3";
      document.querySelector("[role=status]").textContent = count === 3 ? win : selected ? move : choose;
      reset.textContent = again;
    }

    function center(el) {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }

    function hits(el, px, py) {
      const c = center(el);
      return Math.hypot(c.x - px, c.y - py) <= el.getBoundingClientRect().width * 0.55;
    }

    function finish(matched = false) {
      const id = drag?.id;
      // Clear ownership first so lostpointercapture cannot finish the same drop twice.
      drag = undefined;
      if (id !== undefined && scene.hasPointerCapture(id)) scene.releasePointerCapture(id);
      if (selected) {
        const { token, slot } = selected;
        token.classList.remove("selected");
        token.style.transform = "";
        if (matched) {
          position(token, parseFloat(slot.style.left), 24);
          token.classList.add("placed");
          if (++count === pieces.length) {
            instance.reportResult({ outcome: "win", score: count });
            instance.finish();
          }
        }
      }
      selected = undefined;
      input.camera.setEnabled(true);
      render();
    }

    // Only the SDK interprets scene gestures until a tap selects a piece.
    input.addEventListener(
      "tap",
      ({ detail }) => {
        const rect = scene.getBoundingClientRect();
        selected = pieces.find(
          (p) =>
            !p.token.classList.contains("placed") && hits(p.token, detail.x + rect.left, detail.y + rect.top),
        );
        if (!selected) return;
        input.camera.setEnabled(false);
        selected.token.classList.add("selected");
        render();
      },
      options,
    );
    scene.addEventListener(
      "pointerdown",
      (e) => {
        if (instance.paused || !selected || drag || e.button !== 0) return;
        if (!hits(selected.token, e.clientX, e.clientY)) return finish();
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try {
          scene.setPointerCapture(e.pointerId);
        } catch (error) {
          if (error.name !== "NotFoundError") throw error;
        }
      },
      options,
    );

    function move(e) {
      if (e.pointerId !== drag?.id) return;
      // CSS scales the board, but the token transform uses unscaled board pixels.
      const dx = (e.clientX - drag.x) / scale,
        dy = (e.clientY - drag.y) / scale;
      selected.token.style.transform = "translate(-50%,-50%) translate(" + dx + "px," + dy + "px)";
    }

    window.addEventListener("pointermove", move, options);
    window.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== drag?.id) return;
        move(e);
        const c = center(selected.token);
        finish(hits(selected.slot, c.x, c.y));
      },
      options,
    );
    for (const type of ["pointercancel", "lostpointercapture"]) {
      window.addEventListener(
        type,
        (e) => {
          if (e.pointerId === drag?.id) finish();
        },
        options,
      );
    }

    function cancel() {
      if (selected) finish();
    }

    window.addEventListener("blur", cancel, options);
    window.addEventListener("resize", cancel, options);

    function view() {
      // Keep every destination reachable, even after a zoom or resize.
      const limitX = Math.max(0, (scene.clientWidth - board.offsetWidth * scale * 0.8) / 2);
      const limitY = Math.max(0, (scene.clientHeight - board.offsetHeight * scale * 0.84) / 2 - 48);
      x = Math.max(-limitX, Math.min(limitX, x));
      y = Math.max(-limitY, Math.min(limitY, y));
      board.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
    }

    reset.addEventListener(
      "click",
      () => {
        if (instance.paused) return;
        input.cancel();

        count = 0;
        pieces.forEach(({ token }, i) => {
          token.classList.remove("placed");
          position(token, 20 + 30 * ((i + 1) % 3), 76);
        });
        finish();
        x = y = 0;
        scale = 1;
        view();
      },
      options,
    );

    function frame(now) {
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const camera = input.readFrame().camera;
      if (camera.enabled) {
        // Drag moves the content directly. Steering the view moves content in the opposite direction.
        x += (camera.panDelta.x - dt * camera.panRate.x) * scene.clientWidth;
        y += (camera.panDelta.y - dt * camera.panRate.y) * scene.clientHeight;
        scale = Math.max(0.8, Math.min(1.15, scale * Math.exp(camera.zoomDelta)));
        view();
      }
      raf = requestAnimationFrame(frame);
    }

    localeChange = render;
    pause = () => {
      scene.dataset.paused = "true";
      cancelAnimationFrame(raf);
      cancel();
    };
    play = () => {
      scene.dataset.paused = "false";
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    dispose = () => {
      cancelAnimationFrame(raf);
      life.abort();
    };
    render();
    view();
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
});
