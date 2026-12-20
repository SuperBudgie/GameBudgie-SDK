import { test, expect } from "@playwright/test";

test("Three.js parking moves and orbits independently", async ({ page }) => {
  await page.goto("http://127.0.0.1:4178");
  const game = page.frameLocator("iframe"),
    root = game.locator("main");
  const supported = await root.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
  test.skip(!supported, "Browser has no WebGL 2 context");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await expect(game.locator("canvas")).toHaveCount(1);
  await root.focus();
  await page.keyboard.down("ArrowUp");
  await expect.poll(async () => Number(await root.getAttribute("data-z"))).toBeLessThan(3.8);
  await page.keyboard.up("ArrowUp");
  const yaw = Number(await root.getAttribute("data-yaw"));
  const r = await game.locator("#canvas").boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width / 2 + 45, r.y + r.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs(Number(await root.getAttribute("data-yaw")) - yaw))
    .toBeGreaterThan(0.01);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(root).toHaveAttribute("data-paused", "true");
  const z = await root.getAttribute("data-z");
  await page.waitForTimeout(200);
  expect(await root.getAttribute("data-z")).toBe(z);
});

test("parking shows a localized fallback without leaving the player loading", async ({ browser }) => {
  const page = await browser.newPage({ locale: "es-MX" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type === "webgl2" ? null : getContext.call(this, type, ...args);
      };
    });
    await page.goto("http://127.0.0.1:4178");
    await expect(page.getByRole("button", { name: "Pausar", exact: true })).toBeEnabled();
    await expect(page.locator(".status")).toBeHidden();
    const game = page.frameLocator("iframe");
    await expect(game.locator("[role=status]")).toHaveText("Gráficos 3D no disponibles");
    await expect(game.locator("canvas")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
});

test("parking fits the portrait view and only resizes the buffer on viewport changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:4178");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe"),
    root = game.locator("main"),
    canvas = game.locator("canvas");
  test.skip(
    !(await root.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))),
    "WebGL 2 unavailable",
  );
  await expect(root).toHaveAttribute("data-yaw", "0");
  // At zero yaw the obstacles span x = -4 to +4; even the center plane
  // must fit their full width, with the obstacles farther from the camera.
  const halfWidth = await root.evaluate((el) => {
    const surface = el.querySelector("#canvas");
    return (
      (Number(el.dataset.distance) * Math.tan((24 * Math.PI) / 180) * surface.clientWidth) /
      surface.clientHeight
    );
  });
  expect(halfWidth).toBeGreaterThan(4);
  async function checkStableBuffer() {
    await expect
      .poll(() =>
        canvas.evaluate(
          (el) =>
            el.width === Math.floor(el.clientWidth * Math.min(devicePixelRatio, 2)) &&
            el.height === Math.floor(el.clientHeight * Math.min(devicePixelRatio, 2)),
        ),
      )
      .toBe(true);
    const writes = await canvas.evaluate(async (el) => {
      let count = 0;
      const observer = new MutationObserver((records) => (count += records.length));
      observer.observe(el, { attributes: true, attributeFilter: ["width", "height"] });
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      observer.disconnect();
      return count;
    });
    expect(writes).toBe(0);
  }
  await checkStableBuffer();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(root).toHaveAttribute("data-yaw", "0.65");
  await checkStableBuffer();
});
