import { test, expect } from "@playwright/test";

for (const [port, target] of [
  [4175, "#board"],
  [4176, "#map"],
  [4178, "main"],
]) {
  test(`scene drags move the view on ${port}`, async ({ page }) => {
    await page.goto("http://127.0.0.1:" + port);
    const game = page.frameLocator("iframe");
    const scene = game.locator(target);
    const parking = port === 4178;
    if (parking)
      test.skip(
        !(await scene.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))),
        "WebGL 2 unavailable",
      );
    await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
    // A drag moves board content with the pointer or increases orbit yaw.
    const bounds = await game.locator("#scene").boundingBox();
    const startX = bounds.x + bounds.width / 2;
    const startY = bounds.y + bounds.height / 2;
    const position = () =>
      scene.evaluate((el, parking) => {
        const rect = el.getBoundingClientRect();
        return [parking ? Number(el.dataset.yaw) : rect.x, rect.y];
      }, parking);
    for (const sign of [-1, 1]) {
      await page.mouse.move(startX, startY);
      const [x, y] = await position();
      await page.mouse.down();
      try {
        await page.mouse.move(startX + sign * 30, startY + sign * 20, { steps: 4 });
        await expect
          .poll(async () => {
            const [nextX, nextY] = await position();
            return (nextX - x) * sign > 0 && (parking || (nextY - y) * sign > 0);
          })
          .toBe(true);
      } finally {
        await page.mouse.up();
      }
    }
  });
}
