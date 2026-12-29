import { test, expect } from "@playwright/test";

test("movement, action and scene gestures stay independent when capture fails and release lands elsewhere", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173");
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const result = await page.evaluate(async () => {
    const { createGameInput } = await import("./game/_sdk/input/index.js");
    const root = document.createElement("div"),
      scene = document.createElement("div");
    root.style.cssText = "position:fixed;inset:0;z-index:100";
    root.append(scene);
    document.body.append(root);
    const input = createGameInput({
      root,
      scene,
      controls: "always",
      config: {
        movement: "joystick",
        actions: ["Jump"],
        camera: { type: "orbit" },
      },
    });
    try {
      const shadow = root.lastElementChild.shadowRoot;
      const move = shadow.querySelector(".move");
      const jump = shadow.querySelector("button");
      // Force the window-level fallback even in browsers that support pointer capture.
      for (const el of [scene, move, jump]) {
        el.setPointerCapture = () => {
          throw new DOMException("Capture unavailable", "NotFoundError");
        };
      }
      const emit = (target, type, pointerId, x = 20) => {
        const rect = target.getBoundingClientRect();
        target.dispatchEvent(
          new PointerEvent(type, {
            pointerId,
            pointerType: "touch",
            clientX: rect.left + (target !== scene && rect.width ? rect.width * 0.85 : x),
            clientY: rect.top + rect.height / 2,
            bubbles: true,
            composed: true,
            cancelable: true,
          }),
        );
      };
      emit(move, "pointerdown", 1);
      emit(scene, "pointerdown", 2);
      emit(jump, "pointerdown", 3);
      emit(scene, "pointermove", 2, 60);
      const active = input.readFrame();
      emit(root, "pointerup", 1);
      emit(scene, "pointermove", 2, 100);
      const partial = input.readFrame();
      emit(root, "pointercancel", 2);
      emit(root, "pointercancel", 3);
      emit(scene, "pointermove", 2, 140);
      const stopped = input.readFrame();
      let taps = 0;
      input.addEventListener("tap", () => taps++);
      emit(scene, "pointerdown", 4);
      emit(root, "pointerup", 4);
      emit(scene, "pointermove", 4, 80);
      const stray = input.readFrame();
      emit(scene, "pointerdown", 5);
      input.camera.setEnabled(false);
      input.camera.setEnabled(true);
      emit(scene, "pointermove", 5, 80);
      const locked = input.readFrame();
      // The previous release was missed. A fresh press can reuse the ID.
      emit(scene, "pointerdown", 5);
      emit(scene, "pointermove", 5, 80);
      const fresh = input.readFrame();
      return { active, partial, stopped, stray, locked, fresh, taps };
    } finally {
      input.dispose();
      root.remove();
    }
  });
  expect(errors).toEqual([]);
  expect(result.active.movement.x).toBeGreaterThan(0);
  expect(result.active.actions.action1.held).toBe(true);
  expect(result.active.camera.rotateDelta.x).toBeGreaterThan(0);
  expect(result.partial.movement.x).toBe(0);
  expect(result.partial.camera.rotateDelta.x).toBeGreaterThan(0);
  expect(result.partial.actions.action1.held).toBe(true);
  expect(result.stopped.camera.rotateDelta.x).toBe(0);
  expect(result.stopped.edges).toEqual([{ id: "action1", type: "cancelled" }]);
  expect(result.stray.camera.rotateDelta.x).toBe(0);
  expect(result.locked.camera.rotateDelta.x).toBe(0);
  expect(result.fresh.camera.rotateDelta.x).toBeGreaterThan(0);
  expect(result.taps).toBe(0);
});

test("closed shadow scenes emit one tap and discard outside releases", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  const host = await page.evaluateHandle(async () => {
    const { createGameInput } = await import("./game/_sdk/input/index.js");
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;z-index:100";
    document.body.append(host);
    const root = document.createElement("div"),
      scene = document.createElement("div");
    host.attachShadow({ mode: "closed" }).append(root);
    scene.style.cssText = "width:160px;height:160px";
    root.append(scene);
    const input = createGameInput({ root, scene, config: { camera: { type: "orbit" } } });
    host.taps = [];
    input.addEventListener("tap", (e) => host.taps.push(e.detail));
    host.fixture = { root, scene, input };
    return host;
  });
  await page.mouse.click(40, 50);
  expect(await host.evaluate((el) => el.taps)).toEqual([{ x: 40, y: 50, pointerType: "mouse" }]);
  const result = await host.evaluate((el) => {
    const { root, scene, input } = el.fixture;
    scene.setPointerCapture = () => {
      throw new DOMException("Unavailable", "NotFoundError");
    };
    const emit = (target, type, id, x = 40) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerType: "touch",
          pointerId: id,
          clientX: x,
          clientY: 50,
        }),
      );
    for (const [id, target] of [root, el, document.body].entries()) {
      emit(scene, "pointerdown", id + 2);
      emit(target, "pointerup", id + 2);
      emit(scene, "pointermove", id + 2, 100);
    }
    emit(scene, "pointerdown", 6);
    emit(scene, "pointercancel", 6);
    emit(scene, "pointerdown", 7);
    emit(scene, "pointerup", 7);
    const delta = input.readFrame().camera.rotateDelta;
    input.dispose();
    el.remove();
    return { delta, taps: el.taps };
  });
  expect(result.delta).toEqual({ x: 0, y: 0 });
  expect(result.taps.map((t) => t.pointerType)).toEqual(["mouse", "touch"]);
});

test("detached input follows the scene across closed shadow mounts", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  const fixture = await page.evaluateHandle(async () => {
    const { createGameInput } = await import("./game/_sdk/input/index.js");
    const root = document.createElement("div"),
      scene = document.createElement("div");
    root.append(scene);
    scene.style.cssText = "width:160px;height:160px";
    const input = createGameInput({ root, scene, config: { camera: { type: "orbit" } } });
    const taps = [];
    input.addEventListener("tap", (e) => taps.push(e.detail.x));
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;z-index:100";
    document.body.append(host);
    return { host, root, input, taps };
  });
  try {
    for (const depth of [1, 2, 0]) {
      await fixture.evaluate(({ host, root }, depth) => {
        host.replaceChildren();
        let parent = host;
        for (let i = 0; i < depth; i++) {
          const child = document.createElement("div");
          parent.append(child);
          parent = child.attachShadow({ mode: "closed" });
        }
        parent.append(root);
      }, depth);
      await page.mouse.click(40 + depth, 50);
    }
    expect(await fixture.evaluate(({ taps }) => taps)).toEqual([41, 42, 40]);
  } finally {
    await fixture.evaluate(({ input, host }) => {
      input.dispose();
      host.remove();
    });
    await fixture.dispose();
  }
});
