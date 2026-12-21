import { test, expect } from "@playwright/test";

const url = "http://127.0.0.1:4179";

async function requireGraphics(game) {
  if (!(await game.locator("#error").isVisible())) return;
  const supported = await game.locator("canvas").evaluate((el) => !!el.getContext("webgl2"));
  test.skip(!supported, "This browser has no WebGL 2 context");
  throw new Error("Starfall failed to initialize with an available WebGL 2 context");
}

for (const failure of ["null context", "context exception", "renderer exception"]) {
  test("Starfall shows localized WebGL fallback for " + failure, async ({ browser }) => {
    const page = await browser.newPage({ locale: "es-MX" });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.addInitScript((mode) => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (type !== "webgl2") return original.call(this, type, ...args);
          if (mode === "null context") return null;
          if (mode === "context exception") throw new DOMException("WebGL disabled", "InvalidStateError");
          // Context creation succeeds but the renderer cannot query its capabilities.
          return new Proxy(
            {},
            {
              get() {
                throw new Error("Context lost during initialization");
              },
            },
          );
        };
      }, failure);
      await page.goto(url);
      await expect(page.getByRole("button", { name: "Pausar", exact: true })).toBeEnabled();
      await expect(page.locator(".status")).toBeHidden();
      await expect(page.frameLocator("iframe").locator("#error")).toContainText("requiere WebGL 2");
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
}

test("Starfall collects stars, lights the beacon once and replays", async ({ page }) => {
  test.setTimeout(60000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Advance the game's animation clock deterministically, keeping real rendering,
  // input handling, collisions, the host handshake and result reporting.
  await page.addInitScript(() => {
    if (window === window.parent) return;
    let id = 0,
      now = 1000;
    const pending = new Map();
    window.requestAnimationFrame = (fn) => {
      pending.set(++id, fn);
      return id;
    };
    window.cancelAnimationFrame = (key) => pending.delete(key);
    window.advance = (count) => {
      for (let i = 0; i < count; i++) {
        const callbacks = [...pending.values()];
        pending.clear();
        now += 50;
        for (const fn of callbacks) fn(now);
      }
    };
  });
  await page.goto(url);
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({ timeout: 15000 });
  const game = page.frameLocator("iframe"),
    root = game.locator("main"),
    score = game.locator("output");
  await requireGraphics(game);
  await page.evaluate(() => {
    window.wins = [];
    window.addEventListener("message", (e) => {
      if (e.data?.type === "result") window.wins.push(e.data.payload);
    });
  });
  const advance = (n) => root.evaluate((_, count) => window.advance(count), n);
  async function hold(key, n) {
    await page.keyboard.down(key);
    await advance(n);
    await page.keyboard.up(key);
  }
  await expect(root).toHaveAttribute("data-paused", "false");
  await root.focus();
  await advance(1);
  await hold("ArrowLeft", 7);
  await hold("ArrowUp", 13);
  await expect(score).toHaveText("★ 1 / 3");
  await hold("ArrowRight", 7);
  await hold("ArrowUp", 13);
  await expect(game.locator("[role=status]")).toHaveText("Jump for the high star");
  await hold("Space", 4);
  await expect(score).toHaveText("★ 2 / 3");
  await hold("ArrowRight", 7);
  await hold("ArrowUp", 13);
  await expect(score).toHaveText("★ 3 / 3");
  await hold("ArrowLeft", 7);
  await hold("ArrowUp", 8);
  await hold("Shift", 2);
  await expect(game.locator("dialog")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.wins))
    .toEqual([{ outcome: "win", score: 3, durationMs: expect.any(Number) }]);
  await game.getByRole("button", { name: "Play again" }).evaluate((button) => button.click());
  await expect(score).toHaveText("★ 0 / 3");
  await expect(root).toBeFocused();
  expect(errors).toEqual([]);
});

test("Starfall pauses movement, resumes and restarts with an empty score", async ({ page }) => {
  // This case loads two WebGL scenes under software rendering on CI.
  test.slow();
  await page.goto(url);
  const game = page.frameLocator("iframe"),
    root = game.locator("main"),
    score = game.locator("output");
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  await expect(pause).toBeEnabled({ timeout: 15000 });
  await requireGraphics(game);
  await page.getByRole("button", { name: "Camera joystick" }).click();
  await expect(game.locator(".cam")).toBeVisible();
  await pause.click();
  await expect(root).toHaveAttribute("data-paused", "true");
  await expect(score).toHaveText("★ 0 / 3");
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(root).toHaveAttribute("data-paused", "false");
  await root.focus();
  await root.evaluate((el) => {
    for (const code of ["ArrowLeft", "ArrowUp"])
      el.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true }));
  });
  await expect(score).toHaveText("★ 1 / 3", { timeout: 10000 });
  await pause.click();
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  await expect(pause).toBeEnabled({ timeout: 15000 });
  await expect(score).toHaveText("★ 0 / 3");
});
