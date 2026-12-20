import { test, expect } from "@playwright/test";

for (const [port, target] of [
  [4175, "#board"],
  [4176, "#map"],
  [4178, "main"],
]) {
  test(`stick steers the view on ${port}`, async ({ page }) => {
    await page.goto("http://127.0.0.1:" + port);
    const game = page.frameLocator("iframe");
    const scene = game.locator(target);
    const parking = port === 4178;
    if (parking)
      test.skip(
        !(await scene.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))),
        "WebGL 2 unavailable",
      );
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Camera joystick" }).click();
    const stick = game.locator(".cam");
    await expect(stick).toBeVisible();
    // Looking right decreases parking yaw or moves board content left.
    const position = () =>
      scene.evaluate((el, parking) => {
        const rect = el.getBoundingClientRect();
        return [parking ? Number(el.dataset.yaw) : rect.x, rect.y];
      }, parking);
    for (const sign of [-1, 1]) {
      const box = await stick.boundingBox();
      await page.mouse.move(
        box.x + box.width * (0.5 + 0.2 * sign),
        box.y + box.height * (parking ? 0.5 : 0.5 + 0.2 * sign),
      );
      const [x, y] = await position();
      await page.mouse.down();
      try {
        await expect
          .poll(async () => {
            const [nextX, nextY] = await position();
            return (nextX - x) * sign < 0 && (parking || (nextY - y) * sign < 0);
          })
          .toBe(true);
      } finally {
        await page.mouse.up();
      }
    }
  });
}
