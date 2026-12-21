import { test, expect } from "@playwright/test";

async function setup(page, info) {
  await page.goto("http://127.0.0.1:4176");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe");
  const units = game.locator(".unit"),
    pads = game.locator(".pad");
  async function tap(el, offsetY = 0) {
    const r = await el.boundingBox();
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2 + offsetY;
    if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
  await expect(units).toHaveCount(2);
  return { game, units, pads, tap };
}

test("panning preserves selection and orders use transformed coordinates", async ({ page }, info) => {
  const { game, units, pads, tap } = await setup(page, info);
  await tap(units.first());
  await expect(units.first()).toHaveClass(/selected/);
  const scene = await game.locator("#scene").boundingBox();
  const x = scene.x + scene.width / 2,
    y = scene.y + scene.height / 2;
  const before = (await pads.first().boundingBox()).x;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 32, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await pads.first().boundingBox()).x).toBeGreaterThan(before + 20);
  await expect(units.first()).toHaveClass(/selected/);
  await expect(game.locator(".marker:visible")).toHaveCount(0);
  await tap(pads.first());
  await expect(units.first()).not.toHaveClass(/selected/);
  await tap(units.last());
  await tap(pads.last());
  await expect(game.locator(".online")).toHaveCount(2, { timeout: 10000 });
  await expect(game.locator("output")).toHaveText("2 / 2");
  await game.getByRole("button", { name: "Replay" }).click();
  await expect(game.locator("output")).toHaveText("0 / 2");
  await expect(game.locator(".online")).toHaveCount(0);
});

test("overlapping pad targets accept only the nearer pad", async ({ page }, info) => {
  await page.setViewportSize({ width: 568, height: 300 });
  const { units, pads, tap } = await setup(page, info);
  await tap(units.first());
  // Both taps are within both hit radii, on opposite sides of the midpoint.
  await tap(pads.last(), -26);
  await expect(units.first()).toHaveClass(/selected/);
  await tap(pads.first(), 26);
  await expect(pads.first()).toHaveClass(/online/);
  await tap(units.last());
  await tap(pads.last(), -26);
  await expect(pads.last()).toHaveClass(/online/);
});

test("victory clears a drone selected during the final order", async ({ page }, info) => {
  const { game, units, pads, tap } = await setup(page, info);
  await tap(units.first());
  await tap(pads.first());
  await expect(pads.first()).toHaveClass(/online/, { timeout: 10000 });
  await tap(units.last());
  await tap(pads.last());
  await tap(units.first());
  await expect(units.first()).toHaveClass(/selected/);
  await expect(game.locator("output")).toHaveText("2 / 2", { timeout: 10000 });
  await expect(game.locator(".selected")).toHaveCount(0);
});

test("overlapping drones can be selected independently", async ({ page }, info) => {
  const { game, units, tap } = await setup(page, info);
  const scene = await game.locator("#scene").boundingBox();
  const x = scene.x + scene.width * 0.5,
    y = scene.y + scene.height * 0.5;
  const destination = async () => {
    if (info.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  await tap(units.first());
  await destination();
  await tap(units.last());
  await destination();
  await expect(game.locator(".marker:visible")).toHaveCount(0);
  await tap(units.first());
  const first = await game.locator(".selected").textContent();
  await tap(units.first());
  await expect(game.locator(".selected")).not.toHaveText(first);
});

test("camera zoom and Center preserve selection", async ({ page }, info) => {
  const { game, units, pads, tap } = await setup(page, info);
  const map = game.locator("#map"),
    width = (await map.boundingBox()).width;
  await tap(units.first());
  await game.locator("#scene").dispatchEvent("wheel", { deltaY: -120, deltaMode: 0 });
  await expect.poll(async () => (await map.boundingBox()).width).toBeGreaterThan(width + 1);
  await expect(units.first()).toHaveClass(/selected/);
  await tap(pads.first());
  // Check the order immediately, then allow for throttled animation frames on CI.
  await expect(units.first()).not.toHaveClass(/selected/);
  await expect(pads.first()).toHaveClass(/online/, { timeout: 15000 });
  await tap(units.last());
  await expect(units.last()).toHaveClass(/selected/);
  await game.locator("main").focus();
  await page.keyboard.press("Space");
  await expect.poll(async () => Math.abs((await map.boundingBox()).width - width)).toBeLessThan(1);
  await expect(units.last()).toHaveClass(/selected/);
});

test("unsupported locale falls back and translated title is applied", async ({ browser }) => {
  for (const [locale, title] of [
    ["es-MX", "Mando de enlace"],
    ["zh-CN", "中继行动"],
    ["fr-FR", "Relay Command"],
  ]) {
    const context = await browser.newContext({ locale });
    try {
      const page = await context.newPage();
      await page.goto("http://127.0.0.1:4176");
      const game = page.frameLocator("iframe");
      await expect(game.locator(".unit")).toHaveCount(2);
      await expect(page).toHaveTitle(title);
      await expect(page.locator(".title")).toHaveText(title);
      await expect.poll(() => game.locator("html").evaluate((el) => el.ownerDocument.title)).toBe(title);
    } finally {
      await context.close();
    }
  }
});
