import { test, expect } from "@playwright/test";

test("car accelerates, brakes and freezes while paused", async ({ page }) => {
  await page.goto("http://127.0.0.1:4177");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe"),
    canvas = game.locator("canvas");
  await game.locator("main").focus();
  const speed = async () => Number(await canvas.getAttribute("data-speed"));
  await page.keyboard.down("ArrowUp");
  await expect.poll(speed).toBeGreaterThan(0.08);
  await page.keyboard.down("Space");
  await expect.poll(speed).toBeLessThan(0.08);
  await page.keyboard.up("Space");
  await page.keyboard.up("ArrowUp");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(game.locator("main")).toHaveAttribute("data-paused", "true");
  const x = await canvas.getAttribute("data-x");
  const y = await canvas.getAttribute("data-y");
  await page.waitForTimeout(250);
  expect(await canvas.getAttribute("data-x")).toBe(x);
  expect(await canvas.getAttribute("data-y")).toBe(y);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(game.locator("main")).toHaveAttribute("data-paused", "false");
  await game.locator("main").focus();
  await page.keyboard.down("ArrowUp");
  await expect.poll(async () => Number(await canvas.getAttribute("data-x"))).toBeGreaterThan(Number(x));
  await page.keyboard.up("ArrowUp");
});

test("physics supports simultaneous steering, throttle and boost", async ({ page }) => {
  await page.goto("http://127.0.0.1:4177");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  const result = await page
    .frameLocator("iframe")
    .locator("canvas")
    .evaluate(async () => {
      const { stepCar } = await import("./physics.js");
      const run = (boost, brake) => {
        const car = { x: 0.5, y: 0.5, angle: 0, speed: 0 };
        for (let i = 0; i < 30; i++)
          stepCar(
            car,
            { movement: { x: 0.5, y: -1 }, actions: { action1: { held: brake }, action2: { held: boost } } },
            1 / 60,
          );
        return car;
      };
      return { normal: run(false, false), boost: run(true, false), brake: run(false, true) };
    });
  expect(result.boost.speed).toBeGreaterThan(result.normal.speed);
  expect(result.brake.speed).toBeLessThan(result.normal.speed);
  expect(result.boost.angle).toBeGreaterThan(0);
});

test("Replay restores keyboard focus and driving without another click", async ({ page }) => {
  // Script only the first course's physics to reach the real victory UI
  // deterministically; replay uses the original physics implementation.
  await page.route("**/physics.js", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({
      response,
      body:
        source.replace("export function stepCar(", "function originalStepCar(") +
        `
let gate=0;
const course=[[.72,.5],[.72,.24],[.28,.24],[.28,.5]];
export function stepCar(car,input,dt){
 if(gate<course.length){
   if(input.movement.y<0){[car.x,car.y]=course[gate++];}
   return;
 }
 originalStepCar(car,input,dt);
}
`,
    });
  });
  await page.goto("http://127.0.0.1:4177");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  const game = page.frameLocator("iframe"),
    root = game.locator("main"),
    canvas = game.locator("canvas");
  await root.focus();
  await page.keyboard.down("ArrowUp");
  await expect(game.locator("output")).toHaveText("4 / 4");
  await page.keyboard.up("ArrowUp");
  await game.getByRole("button", { name: "Replay", exact: true }).click();
  await expect(root).toBeFocused();
  await expect(game.locator("output")).toHaveText("0 / 4");
  await page.keyboard.down("ArrowUp");
  await expect.poll(async () => Number(await canvas.getAttribute("data-speed"))).toBeGreaterThan(0.08);
  await page.keyboard.up("ArrowUp");
});
