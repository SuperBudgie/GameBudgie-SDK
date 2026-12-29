import { test, expect } from "@playwright/test";

test("player handshake, volume, pause and restart", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Mute", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unmute", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("camera gestures leave the shell and mobile actions unobstructed", async ({ page }, info) => {
  await page.goto("http://127.0.0.1:4174");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe");
  if (info.project.name === "mobile-chromium") {
    await expect(game.getByRole("button", { name: "Lock", exact: true })).toBeVisible();
    await expect(game.locator("[data-action]")).toHaveCount(4);
  }
  await expect(page.locator(".metadata button")).toHaveCount(1);
  await expect(game.locator(".cam")).toHaveCount(0);
});

test("locale follows browser preferences and falls back", async ({ browser }) => {
  const context = await browser.newContext({ locale: "es-MX" });
  const page = await context.newPage();
  try {
    await page.goto("http://127.0.0.1:4173");
    await expect(page.getByRole("button", { name: "Menú", exact: true })).toBeEnabled();
    await expect(page.getByText("Recolector de estrellas", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("held keyboard input requires physical keyup after resume", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const observed = await page
    .frameLocator("iframe")
    .locator("body")
    .evaluate(async (body) => {
      const { createGameInput } = await import("./_sdk/input/index.js");
      const root = document.createElement("div"),
        scene = document.createElement("div");
      root.append(scene);
      body.append(root);
      const input = createGameInput({
        root,
        scene,
        config: { movement: "joystick", actions: ["Jump"] },
        controls: "never",
      });
      const emit = (type, code, repeat = false) =>
        root.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, repeat, cancelable: true }));
      const read = () => input.readFrame();
      emit("keydown", "Space");
      emit("keydown", "KeyW");
      const started = read();
      input.setSuspended(true);
      input.setSuspended(false);
      // Browsers can continue dispatching repeat keydown while the key remains down.
      emit("keydown", "Space", true);
      emit("keydown", "KeyW", true);
      const repeated = read();
      emit("keyup", "Space");
      emit("keyup", "KeyW");
      const afterRelease = read();
      emit("keydown", "Space");
      emit("keydown", "KeyW");
      const fresh = read();
      input.dispose();
      root.remove();
      return {
        started: { action: started.actions.action1.held, up: started.movement.y },
        repeated: {
          action: repeated.actions.action1.held,
          up: repeated.movement.y,
          edges: repeated.edges.map((edge) => edge.type),
        },
        afterRelease: { action: afterRelease.actions.action1.held, up: afterRelease.movement.y },
        fresh: { action: fresh.actions.action1.pressed, up: fresh.movement.y },
      };
    });
  expect(observed.started).toEqual({ action: true, up: -1 });
  expect(observed.repeated).toEqual({ action: false, up: 0, edges: ["cancelled"] });
  expect(observed.afterRelease).toEqual({ action: false, up: 0 });
  expect(observed.fresh).toEqual({ action: true, up: -1 });
});

test("focused action button also suppresses repeats through pause and resume", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const result = await page
    .frameLocator("iframe")
    .locator("body")
    .evaluate(async (body) => {
      const { createGameInput } = await import("./_sdk/input/index.js");
      const root = document.createElement("div"),
        scene = document.createElement("div");
      root.append(scene);
      body.append(root);
      const input = createGameInput({ root, scene, config: { actions: ["Jump"] }, controls: "always" });
      const button = root.lastElementChild.shadowRoot.querySelector("[data-action='action1']");
      const emit = (type, repeat = false) =>
        button.dispatchEvent(
          new KeyboardEvent(type, { code: "Enter", repeat, bubbles: true, cancelable: true }),
        );
      emit("keydown");
      const first = input.readFrame();
      input.setSuspended(true);
      input.setSuspended(false);
      emit("keydown", true);
      const repeat = input.readFrame();
      emit("keyup");
      const release = input.readFrame();
      emit("keydown");
      const fresh = input.readFrame();
      input.dispose();
      root.remove();
      return {
        first: first.actions.action1.held,
        repeat: repeat.actions.action1.held,
        edges: repeat.edges.map((e) => e.type),
        released: release.actions.action1.released,
        fresh: fresh.actions.action1.pressed,
      };
    });
  expect(result).toEqual({ first: true, repeat: false, edges: ["cancelled"], released: false, fresh: true });
});

test("game storage is isolated from player audio preferences", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const observed = await page.evaluate(async () => {
    const { createGame } = await import("./game/_sdk/sdk.js");
    const preference = { volume: 0.4, muted: true };
    const original = localStorage.getItem("gamebudgie:player:audio");
    const key = "gamebudgie:storage:f3ecd556-fc21-47b3-843d-d81d3263dcad:audio";
    const prior = localStorage.getItem(key);
    try {
      localStorage.setItem("gamebudgie:player:audio", JSON.stringify(preference));
      const sdk = await createGame({
        onLoad() {
          const node = document.createElement("div");
          node.id = "game";
          document.body.append(node);
        },
        onPlay() {},
        onPause() {},
        onVolumeChange() {},
        onDispose() {
          document.getElementById("game")?.remove();
        },
        manifest: {
          schemaVersion: 1,
          id: "f3ecd556-fc21-47b3-843d-d81d3263dcad",
          name: "player",
          title: "Test Game",
          description: "Play a game.",
          version: "1",
          entry: "index.html",
        },
      });
      try {
        await sdk.storage.set("audio", { level: 12 });
        return {
          player: JSON.parse(localStorage.getItem("gamebudgie:player:audio")),
          game: await sdk.storage.get("audio"),
          key: localStorage.getItem(key),
        };
      } finally {
        sdk.dispose();
      }
    } finally {
      if (original === null) localStorage.removeItem("gamebudgie:player:audio");
      else localStorage.setItem("gamebudgie:player:audio", original);
      if (prior === null) localStorage.removeItem(key);
      else localStorage.setItem(key, prior);
    }
  });
  expect(observed.player).toEqual({ volume: 0.4, muted: true });
  expect(observed.game).toEqual({ level: 12 });
  expect(JSON.parse(observed.key)).toEqual({ level: 12 });
});

test("missed keyup outside the iframe does not suppress a fresh keydown", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const observed = await page
    .frameLocator("iframe")
    .locator("body")
    .evaluate(async (body) => {
      const { createGameInput } = await import("./_sdk/input/index.js");
      const root = document.createElement("div"),
        scene = document.createElement("div");
      root.append(scene);
      body.append(root);
      const input = createGameInput({
        root,
        scene,
        config: { movement: "joystick", actions: ["Jump"] },
        controls: "never",
      });
      const emit = (type, code, repeat = false) =>
        root.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, repeat, cancelable: true }));
      emit("keydown", "KeyW");
      emit("keydown", "Space");
      const initial = input.readFrame();
      input.setSuspended(true);
      // The corresponding keyup occurs in the host, never in this frame.
      input.setSuspended(false);
      emit("keydown", "KeyW", true);
      emit("keydown", "Space", true);
      const repeated = input.readFrame();
      emit("keydown", "KeyW");
      emit("keydown", "Space");
      const fresh = input.readFrame();
      input.dispose();
      root.remove();
      return {
        initial: { move: initial.movement.y, held: initial.actions.action1.held },
        repeated: {
          move: repeated.movement.y,
          held: repeated.actions.action1.held,
          edges: repeated.edges.map((e) => e.type),
        },
        fresh: {
          move: fresh.movement.y,
          pressed: fresh.actions.action1.pressed,
          held: fresh.actions.action1.held,
        },
      };
    });
  expect(observed.initial).toEqual({ move: -1, held: true });
  expect(observed.repeated).toEqual({ move: 0, held: false, edges: ["cancelled"] });
  expect(observed.fresh).toEqual({ move: -1, pressed: true, held: true });
});

test("focused action button recovers when its keyup is missed", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const result = await page
    .frameLocator("iframe")
    .locator("body")
    .evaluate(async (body) => {
      const { createGameInput } = await import("./_sdk/input/index.js");
      const root = document.createElement("div"),
        scene = document.createElement("div");
      root.append(scene);
      body.append(root);
      const input = createGameInput({ root, scene, config: { actions: ["Jump"] }, controls: "always" });
      const button = root.lastElementChild.shadowRoot.querySelector("[data-action='action1']");
      const emit = (repeat) =>
        button.dispatchEvent(
          new KeyboardEvent("keydown", { code: "Enter", repeat, bubbles: true, cancelable: true }),
        );
      emit(false);
      input.readFrame();
      input.setSuspended(true);
      input.setSuspended(false);
      emit(true);
      const repeat = input.readFrame();
      emit(false);
      const fresh = input.readFrame();
      input.dispose();
      root.remove();
      return {
        repeatHeld: repeat.actions.action1.held,
        cancelled: repeat.edges.map((e) => e.type),
        freshPressed: fresh.actions.action1.pressed,
      };
    });
  expect(result).toEqual({ repeatHeld: false, cancelled: ["cancelled"], freshPressed: true });
});

test("Space released after focus transfers to an action button clears the keyboard action", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const observed = await page
    .frameLocator("iframe")
    .locator("body")
    .evaluate(async (body) => {
      const { createGameInput } = await import("./_sdk/input/index.js");
      const root = document.createElement("div"),
        scene = document.createElement("div");
      root.append(scene);
      body.append(root);
      const input = createGameInput({ root, scene, config: { actions: ["Jump"] }, controls: "always" });
      const button = root.lastElementChild.shadowRoot.querySelector("[data-action='action1']");
      const emit = (target, type, code) =>
        target.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
      emit(root, "keydown", "Space");
      const held = input.readFrame().actions.action1.held;
      button.focus();
      emit(button, "keyup", "Space");
      const result = input.readFrame();
      input.dispose();
      root.remove();
      return { held, released: result.actions.action1.released, stillHeld: result.actions.action1.held };
    });
  expect(observed).toEqual({ held: true, released: true, stillHeld: false });
});

// Use the real browser keyboard and an independent input instance whose
// frames are not consumed by the example game's animation loop.
async function keyboardFixture(page, config = { movement: "joystick", actions: ["Jump", "Dash"] }) {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe");
  await game.locator("body").evaluate(async (body, config) => {
    const { createGameInput } = await import("./_sdk/input/index.js");
    const root = document.createElement("div"),
      scene = document.createElement("div");
    root.id = "keyboard-test-root";
    root.style.cssText = "position:fixed;inset:0;z-index:100";
    root.append(scene);
    body.append(root);
    root.testInput = createGameInput({
      root,
      scene,
      config,
      controls: "always",
    });
  }, config);
  const root = game.locator("#keyboard-test-root");
  return {
    root,
    first: root.locator("[data-action='action1']"),
    second: root.locator("[data-action='action2']"),
    read: () => root.evaluate((el) => el.testInput.readFrame()),
  };
}

test("native Space keyup after Tab reaches the original gameplay action", async ({ page }) => {
  const { root, first, read } = await keyboardFixture(page);
  await root.focus();
  await expect(root).toBeFocused();
  await page.keyboard.down("Space");
  expect((await read()).actions.action1).toEqual({ held: true, pressed: true, released: false });

  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  expect((await read()).actions.action1.held).toBe(true);
  await page.keyboard.up("Space");
  const released = await read();
  expect(released.actions.action1).toEqual({ held: false, pressed: false, released: true });
  expect(released.edges).toEqual([{ id: "action1", type: "released" }]);

  // A fresh Space press still activates the focused control normally.
  await page.keyboard.down("Space");
  expect((await read()).actions.action1.pressed).toBe(true);
  await page.keyboard.up("Space");
  expect((await read()).actions.action1).toEqual({ held: false, pressed: false, released: true });
});

test("held keys retain their original actions when focus changes", async ({ page }) => {
  const { root, second, read } = await keyboardFixture(page);
  await root.focus();
  await page.keyboard.down("Space");
  await page.keyboard.down("w");
  const started = await read();
  expect(started.actions.action1.held).toBe(true);
  expect(started.movement.y).toBe(-1);

  await second.focus();
  await expect(second).toBeFocused();
  // An auto-repeat on the new focus target must not establish another binding.
  await page.keyboard.down("Space");
  const repeated = await read();
  expect(repeated.actions.action1.held).toBe(true);
  expect(repeated.actions.action2.held).toBe(false);
  expect(repeated.edges).toEqual([]);

  await page.keyboard.down("Enter");
  expect((await read()).actions.action2.pressed).toBe(true);
  await page.keyboard.up("Space");
  await page.keyboard.up("w");
  const released = await read();
  expect(released.actions.action1).toEqual({ held: false, pressed: false, released: true });
  expect(released.actions.action2.held).toBe(true);
  expect(released.movement).toEqual({ x: 0, y: 0 });
  expect(released.edges).toEqual([{ id: "action1", type: "released" }]);

  await page.keyboard.up("Enter");
  expect((await read()).actions.action2).toEqual({ held: false, pressed: false, released: true });
});

test("Space and Enter are independent sources on the same action button", async ({ page }) => {
  const { first, read } = await keyboardFixture(page);
  await first.focus();
  await page.keyboard.down("Space");
  await page.keyboard.down("Enter");
  expect((await read()).edges).toEqual([{ id: "action1", type: "pressed" }]);
  await page.keyboard.up("Space");
  const partial = await read();
  expect(partial.actions.action1.held).toBe(true);
  expect(partial.edges).toEqual([]);
  await page.keyboard.up("Enter");
  expect((await read()).actions.action1).toEqual({ held: false, pressed: false, released: true });
});

test("button blur cancels only its owned key and repeats cannot restart it", async ({ page }) => {
  const { root, second, read } = await keyboardFixture(page);
  await second.focus();
  await page.keyboard.down("Space");
  expect((await read()).actions.action2.pressed).toBe(true);
  await root.focus();
  const cancelled = await read();
  expect(cancelled.actions.action2.held).toBe(false);
  expect(cancelled.edges).toEqual([{ id: "action2", type: "cancelled" }]);
  await page.keyboard.down("Space");
  const repeated = await read();
  expect(repeated.actions.action1.held).toBe(false);
  expect(repeated.edges).toEqual([]);
  await page.keyboard.up("Space");
  await page.keyboard.down("Space");
  expect((await read()).actions.action1.pressed).toBe(true);
  await page.keyboard.up("Space");
  expect((await read()).actions.action1.held).toBe(false);
});

test("repeating Escape in a focused toolbar only toggles pause once", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Menu", exact: true }).focus();
  await page.keyboard.down("Escape");
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++)
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "Escape",
          key: "Escape",
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
  await page.keyboard.up("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeVisible();
});

test("Camera Lab localizes both modes and fits Spanish labels in landscape", async ({ browser }) => {
  const context = await browser.newContext({
    locale: "es-MX",
    hasTouch: true,
    viewport: { width: 568, height: 320 },
  });
  try {
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:4174");
    await expect(page.getByRole("button", { name: "Menú", exact: true })).toBeEnabled();
    const game = page.frameLocator("iframe");
    await expect(game.locator("#hint")).toContainText("Arrastra para girar");
    const buttons = game.locator("[data-action]");
    await expect(buttons).toHaveText(["Bloquear", "Reiniciar", "Acercar", "Alejar"]);
    for (const button of await buttons.all()) {
      const caption = button.locator("span");
      await expect(caption).toBeVisible();
      const layout = await caption.evaluate((el) => {
        // Measure only text lines. Selecting the button also counts the caption box.
        const range = document.createRange();
        range.selectNodeContents(el);
        const b = el.getBoundingClientRect();
        const lines = [...range.getClientRects()];
        // Account for subpixel rounding between font metrics and CSS line boxes.
        const overflow = lines.map((rect) =>
          Math.max(b.left - rect.left, rect.right - b.right, b.top - rect.top, rect.bottom - b.bottom),
        );
        return { label: el.textContent, lines: lines.length, overflow: Math.max(...overflow) };
      });
      expect(layout.lines).toBeGreaterThan(0);
      expect(layout.lines).toBeLessThanOrEqual(2);
      expect(layout.overflow, layout.label).toBeLessThanOrEqual(1);
    }
    await game.getByRole("button", { name: "Bloquear", exact: true }).tap();
    await expect(game.locator("#hint")).toContainText("Cámara bloqueada");
  } finally {
    await context.close();
  }
});

test("mouse press on a visible action releases outside the button", async ({ page }, info) => {
  test.skip(info.project.use.hasTouch, "Touch contexts exercise native taps in Camera Lab");
  await page.goto("http://127.0.0.1:4174");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe");
  await game.locator("body").evaluate(async (body) => {
    const { createGameInput } = await import("./_sdk/input/index.js");
    const root = document.createElement("div"),
      scene = document.createElement("div");
    root.style.cssText = "position:fixed;inset:0";
    root.append(scene);
    body.append(root);
    const input = createGameInput({ root, scene, controls: "always", config: { actions: ["Jump"] } });
    root.addEventListener("read", () => {
      root.dataset.held = String(input.readFrame().actions.action1.held);
    });
    root.id = "mouse-test";
  });
  const root = game.locator("#mouse-test");
  const held = () =>
    root.evaluate((el) => {
      el.dispatchEvent(new Event("read"));
      return el.dataset.held;
    });
  await game.getByRole("button", { name: "Jump" }).hover();
  await page.mouse.down();
  expect(await held()).toBe("true");
  await page.mouse.move(40, 40);
  await page.mouse.up();
  expect(await held()).toBe("false");
});

test("platform key slots match virtual actions and movement aliases", async ({ page }) => {
  const { root, read } = await keyboardFixture(page, {
    movement: "joystick",
    actions: ["A", "B", "C", "D"],
  });
  await root.focus();
  for (const [key, id] of [
    ["Space", "action1"],
    ["j", "action2"],
    ["k", "action3"],
    ["Shift", "action4"],
  ]) {
    await page.keyboard.down(key);
    expect((await read()).actions[id]).toEqual({ held: true, pressed: true, released: false });
    await page.keyboard.up(key);
    expect((await read()).actions[id]).toEqual({ held: false, pressed: false, released: true });
    await root.locator('[data-action="' + id + '"]').click();
    expect((await read()).actions[id]).toEqual({ held: false, pressed: true, released: true });
  }
  await page.keyboard.down("w");
  await page.keyboard.down("ArrowUp");
  await page.keyboard.down("d");
  const diagonal = (await read()).movement;
  expect(diagonal.x).toBeCloseTo(Math.SQRT1_2);
  expect(diagonal.y).toBeCloseTo(-Math.SQRT1_2);
  await page.keyboard.up("w");
  expect((await read()).movement).toEqual(diagonal);
  await page.keyboard.up("ArrowUp");
  await page.keyboard.up("d");
  expect((await read()).movement).toEqual({ x: 0, y: 0 });
});

test("the fourth action stays held until both Shift keys are released", async ({ page }) => {
  const { root, read } = await keyboardFixture(page, { actions: ["Jump", "Dash", "Use", "Run"] });
  await root.focus();
  await page.keyboard.down("ShiftLeft");
  await page.keyboard.down("ShiftRight");
  await read();
  await page.keyboard.up("ShiftLeft");
  expect((await read()).actions.action4).toEqual({ held: true, pressed: false, released: false });
  await page.keyboard.up("ShiftRight");
  expect((await read()).actions.action4).toEqual({ held: false, pressed: false, released: true });
});

test("keyboard D-pad uses cardinal directions and ignores undeclared action slots", async ({ page }) => {
  const { root, read } = await keyboardFixture(page, { movement: "dpad", actions: ["A"] });
  await root.focus();
  await page.keyboard.down("ArrowUp");
  expect((await read()).movement).toEqual({ x: 0, y: -1 });
  await page.keyboard.down("ArrowRight");
  expect((await read()).movement).toEqual({ x: 1, y: 0 });
  await page.keyboard.up("ArrowRight");
  expect((await read()).movement).toEqual({ x: 0, y: -1 });
  await page.keyboard.up("ArrowUp");
  await page.keyboard.press("j");
  expect((await read()).edges).toEqual([]);
});

test("scene clicks reach the game without triggering virtual actions", async ({ page }) => {
  const { root, read } = await keyboardFixture(page, { actions: ["Jump", "Attack", "Skill", "Dash"] });
  const scene = root.locator(":scope > div").first();
  await scene.evaluate((el) => {
    el.style.cssText = "width:100px;height:100px";
    el.addEventListener("pointerdown", (event) => {
      el.dataset.button = String(event.button);
    });
  });
  for (const button of ["left", "right"]) {
    await scene.click({ button });
    await expect(scene).toHaveAttribute("data-button", button === "left" ? "0" : "2");
    expect((await read()).edges).toEqual([]);
  }
});
