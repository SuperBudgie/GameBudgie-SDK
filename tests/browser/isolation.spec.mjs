import { test, expect } from "@playwright/test";

test("isolated frame rejects stale, malformed and misdirected messages", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const manifest = await (await fetch("./game.json")).json();
    const root = document.createElement("section");
    document.body.replaceChildren(root);
    const options = { root, manifest, gameBase: new URL("./", location.href) };
    let rejected = false;
    try {
      createPlayer(options);
    } catch (error) {
      rejected = error.message.includes("trustedLocal");
    }
    if (!rejected) throw Error("Expected untrusted same-origin rejection");
    const player = createPlayer({ ...options, gameBase: "http://127.0.0.1:4174/game/" });
    window.results = [];
    player.addEventListener("result", (e) => window.results.push(e.detail.score));
  });
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  await expect(pause).toBeEnabled();
  const frame = page.locator("iframe");
  const session = async () => new URL(await frame.getAttribute("src")).searchParams.get("gbSession");
  const old = await session();
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  await expect.poll(session).not.toBe(old);
  await expect(pause).toBeEnabled();
  const current = await session();
  const game = page.frames().find((frame) => frame.url().includes(current));
  await page.evaluate((session) => {
    const data = { version: 1, type: "result", session, payload: { outcome: "win", score: 1 } };
    const source = window.frames[0];
    window.dispatchEvent(new MessageEvent("message", { data, source, origin: location.origin }));
    window.dispatchEvent(
      new MessageEvent("message", { data, source: window, origin: "http://127.0.0.1:4174" }),
    );
  }, current);
  const blocked = await game.evaluate(
    ([old, session]) => {
      let denied = 0;
      try {
        void parent.document.body;
      } catch {
        denied++;
      }
      try {
        void parent.localStorage.length;
      } catch {
        denied++;
      }
      const send = (extra) =>
        parent.postMessage(
          { type: "result", version: 1, session, payload: { outcome: "win", score: 2 }, ...extra },
          "http://127.0.0.1:4173",
        );
      send({ session: old });
      send({ version: 2 });
      send({ payload: { outcome: "win", score: "bad" } });
      send({ payload: { outcome: "win", score: 3 } });
      return denied;
    },
    [old, current],
  );
  expect(blocked).toBe(2);
  await expect.poll(() => page.evaluate(() => window.results)).toEqual([3]);
});

test("player preloads a game and reports effective play", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const manifest = await (await fetch("./game.json")).json();
    const root = document.createElement("section");
    document.body.append(root);
    window.player = createPlayer({
      root,
      manifest,
      gameBase: "http://127.0.0.1:4174/game/",
      autoplay: false,
    });
  });
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.player.playing)).toBe(false);
  await page.evaluate(() => window.player.play());
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  await page.evaluate(() => window.player.pause());
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(false);
});

test("failure permits restart, volume preserves mute and stop events are balanced", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/game/index.html");
  await page.route("**/game/game.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
 import {createGame} from "./_sdk/index.js";
 const manifest=await (await fetch("./game.json")).json();
 await createGame({manifest,onLoad(){},onPlay(){if(!sessionStorage.getItem("retry")){sessionStorage.setItem("retry","1");throw Error("play")}},onPause(){},onDispose(){}}).catch(()=>{});
 `,
    }),
  );
  await page.evaluate(async () => {
    const { createPlayer } = await import("./_sdk/player.js");
    const root = document.createElement("section");
    document.body.replaceChildren(root);
    const manifest = await (await fetch("./game.json")).json();
    window.events = [];
    const player = (window.player = createPlayer({
      root,
      manifest,
      gameBase: new URL("./", location.href),
      trustedLocal: true,
    }));
    for (const type of ["ready", "gameplaystart", "gameplaystop", "error"])
      player.addEventListener(type, (e) => window.events.push(type === "error" ? e.detail.code : type));
  });
  await expect(page.locator(".status")).toHaveText("Game could not load");
  const events = () => page.evaluate(() => window.events);
  expect(await events()).toEqual(["ready", "PLAY_FAILED"]);
  await page.evaluate(() => window.player.restart());
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  await page.evaluate(() => window.player.setMuted(true));
  await page.getByRole("slider").evaluate((el) => {
    el.value = "30";
    el.dispatchEvent(new Event("input"));
  });
  await expect(page.getByRole("button", { name: "Unmute", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.evaluate(() => window.player.restart());
  await expect.poll(() => page.evaluate(() => window.player.playing)).toBe(true);
  await page.evaluate(() => window.player.dispose());
  expect(await events()).toEqual([
    "ready",
    "PLAY_FAILED",
    "ready",
    "gameplaystart",
    "gameplaystop",
    "ready",
    "gameplaystart",
    "gameplaystop",
  ]);
});
