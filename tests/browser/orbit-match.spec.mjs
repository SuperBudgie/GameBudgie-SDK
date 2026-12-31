import { test, expect } from "@playwright/test";

async function setup(page) {
  await page.goto("http://127.0.0.1:4175");
  await expect(page.getByRole("button", { name: "Menu", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe");
  const piece = (i) => game.locator('.piece[data-id="' + i + '"]');
  const slot = (i) => game.locator('.slot[data-id="' + i + '"]');
  const center = async (el) => {
    const r = await el.boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  async function select(i) {
    const at = await center(piece(i));
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
    await expect(piece(i)).toHaveClass(/selected/);
  }
  async function drag(i, j) {
    await page.mouse.move(...(await center(piece(i))));
    await page.mouse.down();
    await page.mouse.move(...(await center(slot(j))), { steps: 5 });
    await page.mouse.up();
  }
  return { game, piece, slot, center, select, drag };
}

test("match, reject incorrect drops, win and replay", async ({ page }) => {
  const { game, piece, select, drag } = await setup(page);
  await select(0);
  await drag(0, 1);
  await expect(piece(0)).toHaveClass("piece");
  await expect(game.locator("output")).toHaveText("0 / 3");
  for (let i = 0; i < 3; i++) {
    await select(i);
    await drag(i, i);
    await expect(piece(i)).toHaveClass(/placed/);
  }
  await expect(game.locator("[role=status]")).toHaveText("All three matched!");
  await game.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(game.locator(".placed")).toHaveCount(0);
  await expect(game.locator("output")).toHaveText("0 / 3");
});

test("cancel and pause release selection and restore panning", async ({ page }) => {
  const { game, piece, center, select } = await setup(page);
  const board = game.locator("#board");
  const position = () => board.evaluate((el) => el.style.transform);
  await select(0);
  const initial = await position();
  await game.locator("#scene").evaluate((scene) => {
    scene.addEventListener(
      "pointerdown",
      (e) => {
        scene.dragId = e.pointerId;
      },
      { once: true },
    );
  });
  await page.mouse.move(...(await center(piece(0))));
  await page.mouse.down();
  await page.mouse.move(...(await center(board)), { steps: 4 });
  expect(await position()).toBe(initial);
  await game.locator("#scene").evaluate((scene) => {
    // Use the ID of the captured mouse pointer recorded during this drag.
    scene.dispatchEvent(new PointerEvent("pointercancel", { pointerId: scene.dragId, bubbles: true }));
  });
  await expect(piece(0)).toHaveClass("piece");
  await page.mouse.up();
  await select(1);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  // The host toggles its menu before the iframe receives the playback message.
  const scene = game.locator("#scene");
  await expect(scene).toHaveAttribute("data-paused", "true");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(scene).toHaveAttribute("data-paused", "false");
  await expect(piece(1)).toHaveClass("piece");
  const [x, y] = await center(board);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(position).not.toBe(initial);
});

test("Reset clears placed pieces after camera locking", async ({ page }, info) => {
  const { game, piece, select, drag } = await setup(page);
  await select(0);
  await drag(0, 0);
  await expect(piece(0)).toHaveClass(/placed/);
  const reset = game.getByRole("button", { name: "Reset", exact: true });
  if (info.project.use.hasTouch) await reset.tap();
  else await reset.click();
  await expect(game.locator("output")).toHaveText("0 / 3");
  await expect(game.locator(".placed")).toHaveCount(0);
});
