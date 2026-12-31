import { test, expect } from "@playwright/test";

test("menu keeps audio and lifecycle separate from the persistent share action", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("section");
    root.style.height = "100vh";
    document.body.replaceChildren(root);
    window.player = createPlayer({
      root,
      gameBase: new URL("./", location.href),
      trustedLocal: true,
      manifest: await (await fetch("./game.json")).json(),
      onClose: () => {
        window.closedPlayer = true;
      },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await expect(button("Menu")).toBeEnabled();
  await expect(button("Restart")).toBeHidden();
  await button("Menu").click();
  await expect(page.getByText("Game paused", { exact: true })).toBeVisible();
  await expect(page.locator(".tools > span")).toHaveText("Star Collector");
  expect(await page.locator(".status").evaluate((el) => getComputedStyle(el).backgroundColor)).toContain(
    "rgba",
  );
  const stage = await page.locator(".stage").boundingBox();
  const tools = await page.locator(".tools").boundingBox();
  expect(Math.abs(tools.x + tools.width / 2 - stage.x - stage.width / 2)).toBeLessThan(2);
  expect(Math.abs(tools.y + tools.height / 2 - stage.y - stage.height / 2)).toBeLessThan(2);
  const audio = await button("Mute").boundingBox();
  expect((await button("Restart").boundingBox()).y).toBeGreaterThan(audio.y + audio.height);
  await expect(button("Share")).toBeInViewport();
  await expect(button("Restart")).toBeInViewport();
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    window.open = (url) => {
      window.destination = url;
      return null;
    };
    window.player.setLocale("es");
  });
  await button("Compartir").click();
  await expect(button("Continuar")).toBeHidden();
  await expect(button("Compartir")).toBeVisible();
  await button("Telegram").click();
  expect(await page.evaluate(() => window.destination)).toBe(
    "https://t.me/share/url?url=" + encodeURIComponent(page.url()),
  );
  await page.evaluate(() => window.player.setLocale("en"));
  await button("Menu").click();
  await page.setViewportSize({ width: 740, height: 360 });
  await expect(button("Resume")).toBeInViewport();
  await page.locator(".stage").click({ position: { x: 10, y: 20 } });
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  await expect(button("Restart")).toBeHidden();
  await page.setViewportSize({ width: 1100, height: 680 });
  await button("Menu").click();
  await expect(button("Restart")).toBeInViewport();
  await expect(page.locator(".brand")).toHaveText("GameBudgie");
  await button("Close").click();
  expect(await page.evaluate(() => window.closedPlayer)).toBe(true);
});

test("the shortcut guide dismisses the menu and Select toggles it once", async ({ page }, info) => {
  test.skip(info.project.name === "mobile-chromium");
  await page.goto("http://127.0.0.1:4173/");
  const menu = page.locator(".menu");
  const guide = page.locator(".legend kbd").last();
  await menu.click();
  await guide.click();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".status.paused")).toBeHidden();

  // Both clicks belong to Select. Document capture must not toggle the menu twice.
  const select = page.locator(".pad-system button").first();
  await select.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await select.click();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
});

test("desktop shell fits the stage above the fold with square corners", async ({ page }, info) => {
  test.skip(info.project.name === "mobile-chromium");
  await page.goto("http://127.0.0.1:4173/");
  const shell = page.locator(".shell");
  await expect(shell).toHaveCSS("border-top-left-radius", "0px");
  await expect(page.locator(".title")).toHaveCSS("color", "rgb(255, 255, 255)");
  const language = page.getByRole("combobox");
  await expect(language).toHaveCSS("background-image", /data:image\/svg/);
  await expect(language).toHaveCSS("border-top-width", "2px");
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1920, 1080],
    [2560, 1440],
  ]) {
    await page.setViewportSize({ width, height });
    const stage = await page.locator(".stage").boundingBox();
    const shellWidth = (await shell.boundingBox()).width;
    await expect(page.locator(".sidebar")).toBeVisible();
    const sidebar = await page.locator(".sidebar").boundingBox();
    expect(Math.abs(stage.height - sidebar.height)).toBeLessThan(1);
    expect(Math.abs(stage.width + sidebar.width - shellWidth)).toBeLessThan(1);
    expect(stage.width / stage.height).toBeCloseTo(16 / 9, 2);
    expect(stage.y + stage.height).toBeLessThanOrEqual(height);
  }
});

for (const movement of ["dpad", "joystick"]) {
  test(
    "manifest " + movement + " maps to desktop shortcuts and mobile touch controls",
    async ({ page }, info) => {
      await page.route("**/game/game.json", async (route) => {
        const response = await route.fetch();
        const manifest = await response.json();
        manifest.input.movement = movement;
        await route.fulfill({ response, json: manifest });
      });
      await page.route("**/game/src/game.js", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: `import {createGame} from "../_sdk/index.js";
 const manifest=await (await fetch("./game.json")).json();
 window.game=await createGame({manifest,onLoad(){},onPlay(){},onPause(){},onDispose(){}});
 `,
        }),
      );
      await page.goto("http://127.0.0.1:4173/");
      await expect(page.locator(".menu")).toBeEnabled();
      const frame = page.frameLocator("iframe");
      const mobile = info.project.name === "mobile-chromium";
      const pad = page.locator(".controller");
      if (mobile) await expect(pad).toBeHidden();
      const control = mobile ? frame.locator(".move") : pad.locator("." + movement);
      await expect(control).toBeVisible();
      if (mobile) await expect(frame.locator(".move.dpad")).toHaveCount(movement === "dpad" ? 1 : 0);
      const read = () => frame.locator("body").evaluate(() => window.game.input.readFrame());
      if (!mobile) {
        await expect(pad.locator(".pad-actions button")).toHaveCount(4);
        const start = pad.getByRole("button", { name: "Start" });
        await pad.getByRole("button", { name: "Select" }).click();
        await expect(page.locator(".menu")).toHaveAttribute("aria-expanded", "true");
        await start.click();
        await expect(page.locator(".menu")).toHaveAttribute("aria-expanded", "false");
        const keys = pad.locator(".directions kbd");
        await expect(keys).toHaveText(["W", "A", "S", "D", "↑", "←", "↓", "→"]);
        await expect(keys.first()).toBeInViewport();
        await expect(keys.last()).toBeInViewport();
        await expect(pad).toContainText("Boost");
        await expect(pad).toContainText("Space");
        // Plain page content can hold focus without suspending keyboard play.
        await page.locator(".title").evaluate((el) => {
          el.tabIndex = -1;
          el.focus();
        });
        await page.keyboard.down("KeyW");
        await expect.poll(async () => (await read()).movement.y).toBe(-1);
        // Release the pad while both host keyboard bindings remain held.
        await page.keyboard.down("Space");
        await expect.poll(async () => (await read()).actions.action1.held).toBe(true);
        await pad.locator('[data-action="action1"]').first().click();
        const bounds = await control.boundingBox();
        await page.mouse.move(bounds.x + bounds.width * 0.85, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await expect.poll(async () => (await read()).movement.x).toBeGreaterThan(0);
        await page.mouse.up();
        await expect.poll(async () => (await read()).movement.x).toBe(0);
        const held = await read();
        expect(held.movement.y).toBe(-1);
        expect(held.actions.action1.held).toBe(true);
        await page.keyboard.up("Space");
        await page.keyboard.up("KeyW");
        await expect.poll(async () => (await read()).actions.action1.held).toBe(false);
        await page.keyboard.press("Escape");
        const resume = page.locator(".resume");
        await expect(resume).toBeVisible();
        await resume.click();
        await expect.poll(() => frame.locator("body").evaluate(() => window.game.paused)).toBe(false);
        await page.keyboard.down("Space");
        await expect.poll(async () => (await read()).actions.action1.held).toBe(true);
        await page.keyboard.up("Space");

        for (const type of ["search", "radio"]) {
          await page.evaluate((type) => {
            const input = document.createElement("input");
            input.type = type;
            document.body.append(input);
            input.focus();
          }, type);
          await expect(resume).toBeVisible();
          const field = page.locator('body > input[type="' + type + '"]');
          await expect(field).toBeFocused();
          await page.keyboard.press("Space");
          if (type === "radio") await expect(field).toBeChecked();
          else await expect(field).toHaveValue(" ");
          await expect(resume).toBeVisible();
          await resume.click();
          await expect.poll(() => frame.locator("body").evaluate(() => window.game.paused)).toBe(false);
        }
        await frame.locator("#scene").click();
        await page.keyboard.down("KeyW");
        await expect.poll(async () => (await read()).movement.y).toBe(-1);
        await page.keyboard.up("KeyW");
        await expect.poll(async () => (await read()).movement.y).toBe(0);
        await page.keyboard.down("ArrowRight");
        await expect.poll(async () => (await read()).movement.x).toBe(1);
        await page.keyboard.up("ArrowRight");
        await expect.poll(async () => (await read()).movement.x).toBe(0);
        await page.keyboard.down("Space");
        await expect.poll(async () => (await read()).actions.action1.held).toBe(true);
        await page.keyboard.up("Space");
        await expect.poll(async () => (await read()).actions.action1.held).toBe(false);
      }
      await control.scrollIntoViewIfNeeded();
      const rect = await control.boundingBox();
      await page.mouse.move(rect.x + rect.width * 0.85, rect.y + rect.height * 0.65);
      await page.mouse.down();
      await expect.poll(async () => (await read()).movement.x).toBeGreaterThan(0.7);
      const { y } = (await read()).movement;
      if (movement === "dpad") expect(y).toBe(0);
      else expect(y).toBeGreaterThan(0);
      await page.mouse.up();
      await expect.poll(async () => (await read()).movement).toEqual({ x: 0, y: 0 });
      const boost = mobile
        ? frame.locator("[data-action=action1]")
        : pad.locator("button[data-action=action1]");
      await boost.hover();
      await page.mouse.down();
      await expect.poll(async () => (await read()).actions.action1.held).toBe(true);
      if (!mobile) await expect(boost).toHaveClass(/pressed/);
      await page.mouse.move(5, 5);
      await page.mouse.up();
      await expect.poll(async () => (await read()).actions.action1.held).toBe(false);
      if (mobile) return;

      // A lost window or paused session can swallow the matching pointerup.
      for (const interrupt of ["blur", "pause"]) {
        await boost.hover();
        await page.mouse.down();
        await expect.poll(async () => (await read()).actions.action1.held).toBe(true);
        const start = pad.getByRole("button", { name: "Start" });
        if (interrupt === "blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
        else await start.evaluate((key) => key.click());
        await expect(boost).not.toHaveClass(/pressed/);
        await page.mouse.up();
        if (interrupt === "pause") await start.click();
        await expect.poll(async () => (await read()).actions.action1.held).toBe(false);
      }
    },
  );
}

test("the touch arc shows action labels and the desktop guide retains symbols and wordmark", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile-chromium";
  const labels = ["Boost", "Jump", "Grab", "Fire"];
  let count = 0;
  await page.route("**/game/game.json", async (route) => {
    const response = await route.fetch();
    const manifest = await response.json();
    delete manifest.translations;
    manifest.input.actions = labels.slice(0, count);
    await route.fulfill({ response, json: manifest });
  });
  for (; count <= 4; count++) {
    await page.goto("http://127.0.0.1:4173/");
    const pad = page.locator(".pad-actions");
    const slots = mobile ? page.frameLocator("iframe").locator(".actions button") : pad.locator("button");
    await expect(page.locator(".menu")).toBeEnabled();
    await expect(slots).toHaveCount(mobile ? count : 4);
    await expect(slots).toHaveText(mobile ? labels.slice(0, count) : ["A", "X", "Y", "B"]);
    const centers = await slots.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2, width };
      }),
    );
    if (centers.length === 4) {
      const [a, x, y, b] = centers;
      expect(x.x).toBeLessThan(a.x);
      expect(y.y).toBeLessThan(a.y);
      if (mobile) {
        expect(a.width).toBeGreaterThan(x.width);
        expect(x.y).toBeCloseTo(a.y, 0);
        expect(y.x).toBeLessThan(a.x);
        expect(b.x).toBeCloseTo(a.x, 0);
        expect(b.y).toBeLessThan(y.y);
      } else {
        // Firefox can round fractional edges differently across the diamond.
        const widths = centers.map((button) => button.width);
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(0.5);
        expect(y.x).toBeCloseTo(a.x, 0);
        expect(x.y).toBeCloseTo(b.y, 0);
        expect(b.x).toBeGreaterThan(a.x);
      }
    }
    if (mobile) continue;
    const sidebar = page.locator(".sidebar");
    await expect(sidebar).toBeVisible();
    const overflow = await sidebar.evaluate((el) =>
      Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth),
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(pad.locator("button:disabled")).toHaveCount(4 - count);
    const legend = page.locator(".legend");
    await expect(legend.locator("b")).toHaveCount(count);
    await expect(legend.locator("div > kbd")).toHaveText(["Space", "J", "K", "Shift"].slice(0, count));
    const boxes = await pad
      .locator("button")
      .evaluateAll((keys) => keys.map((key) => key.getBoundingClientRect().toJSON()));
    for (const [index, box] of boxes.entries()) {
      expect(box.width).toBeGreaterThan(20);
      for (const other of boxes.slice(index + 1)) {
        const dx = box.x + box.width / 2 - (other.x + other.width / 2);
        const dy = box.y + box.height / 2 - (other.y + other.height / 2);
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual((box.width + other.width) / 2);
      }
    }
  }
  if (mobile) return;
  const bodySize = await page.locator(".details p").evaluate((el) => getComputedStyle(el).fontSize);
  for (const selector of [".bar .menu", ".metadata .share", ".metadata select", ".legend"]) {
    await expect(page.locator(selector)).toHaveCSS("font-size", bodySize);
  }
  const brand = page.locator(".brand");
  await expect(brand).toHaveCSS("font-weight", "1000");
  await expect(brand.locator("b")).toHaveCSS("color", "rgb(54, 186, 255)");
  expect(
    await brand.evaluate(async (el) => {
      const faces = await document.fonts.load('1000 26px "GameBudgie Nunito"');
      return faces.length > 0 && getComputedStyle(el, "::before").transform === "none";
    }),
  ).toBe(true);
});

test("touch labels update in place without resizing controls", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/");
  const result = await page.evaluate(async () => {
    const { createGameInput } = await import("./game/_sdk/input/index.js");
    const root = document.createElement("div");
    const scene = document.createElement("div");
    root.append(scene);
    document.body.append(root);
    const input = createGameInput({
      root,
      scene,
      controls: "always",
      config: { actions: ["Boost", "Jump"] },
    });
    try {
      const buttons = [...root.lastElementChild.shadowRoot.querySelectorAll(".action")];
      const sizes = () => buttons.map((button) => [button.offsetWidth, button.offsetHeight]);
      const before = sizes();
      input.setLocale("de", ["Turbo", "Spezialfähigkeit"]);
      return {
        before,
        after: sizes(),
        labels: buttons.map((button) => [button.textContent, button.getAttribute("aria-label")]),
      };
    } finally {
      input.dispose();
      root.remove();
    }
  });
  expect(result.labels).toEqual([
    ["Turbo", "Turbo"],
    ["Spezialfähigkeit", "Spezialfähigkeit"],
  ]);
  expect(result.after).toEqual(result.before);
});

test("the companion loads only for a visible desktop slot and releases its canvases", async ({
  page,
}, info) => {
  // Keep the GPU idle between keyboard steps, including under software WebGL.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const requests = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/_sdk/companion/index.js")) requests.push(request.url());
  });
  await page.setViewportSize({ width: 820, height: 700 });
  await page.goto("http://127.0.0.1:4175/");
  const panel = page.locator(".companion");
  await expect(panel).toBeAttached();
  await expect(panel).toBeHidden();
  expect(requests).toHaveLength(0);
  if (info.project.name === "mobile-chromium") return;

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(panel).toBeVisible();
  await expect.poll(() => requests.length).toBe(1);
  const supported = await page.evaluate(
    () => !!window.DecompressionStream && !!document.createElement("canvas").getContext("webgl2"),
  );
  if (!supported) {
    await expect(panel).toBeDisabled();
    return;
  }
  await expect(panel).toBeEnabled({ timeout: 15000 });
  const layers = panel.locator("canvas");
  await expect(layers).toHaveCount(2);
  // Measure the rendered sprite center so a size change alone cannot pass the test.
  const flight = layers.last();
  await panel.focus();
  // Let the initial parked frame finish before observing keyboard-driven draws.
  await flight.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
  await flight.evaluate((canvas) => {
    const context = canvas.getContext("2d");
    const draw = context.drawImage.bind(context);
    context.drawImage = (sprite, x, y, width, height) => {
      draw(sprite, x, y, width, height);
      canvas.dataset.center = String(x + width / 2);
    };
  });
  await page.keyboard.press("ArrowRight");
  await expect(flight).toHaveAttribute("data-center", /.+/);
  const right = Number(await flight.getAttribute("data-center"));
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => Number(await flight.getAttribute("data-center"))).toBeLessThan(right);
  await page.keyboard.press("Enter");
  await expect(page.locator(".menu")).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 820, height: 700 });
  await expect(layers).toHaveCount(0);
});

test("the static companion remains when the optional scene cannot load", async ({ page }, info) => {
  test.skip(info.project.name === "mobile-chromium");
  await page.route("**/_sdk/companion/index.js", (route) => route.abort());
  const missing = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/_sdk/companion/index.js"));
  await page.goto("http://127.0.0.1:4175/");
  await missing;
  await expect(page.locator(".companion")).toHaveCSS("background-image", /data:image\/webp/);
  await page.locator(".menu").click();
  await expect(page.locator(".resume")).toBeEnabled();
});
