import test from "node:test";
import assert from "node:assert/strict";
import { connectGame } from "../dist/sdk.js";
import { shareGame } from "../dist/share.js";

test("round notifications do not change playback or submit scores", async () => {
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, getElementById: () => ({}) });
  globalThis.window = new EventTarget();
  const log = [];
  const game = await connectGame(
    {
      manifest: {
        schemaVersion: 1,
        id: "14b30256-d9ad-47ac-91dd-4f03870c69e3",
        name: "demo",
        title: "Demo",
        description: "Test game",
        version: "1",
        entry: "index.html",
      },
      onLoad(g) {
        g.finish();
      },
      onPlay() {
        log.push("play");
      },
      onPause() {
        log.push("pause");
      },
      onDispose() {},
    },
    {
      async initialize(send) {
        send({ type: "state", state: { paused: false, audio: { volume: 1, muted: false }, locale: "en" } });
      },
      ready() {},
      start() {},
      stop() {},
      dispose() {},
      reportResult() {
        log.push("result");
      },
      finish() {
        log.push("finish");
      },
      async share(content) {
        log.push(content);
        return "shared";
      },
    },
  );
  game.finish();
  game.finish();
  assert.equal(game.paused, false);
  assert.equal(await game.share(), "shared");
  assert.equal(await game.share({ text: "Won!" }), "shared");
  assert.equal(await game.share({ url: "https://invalid.example" }), "failed");
  game.dispose();
  game.finish();
  assert.equal(await game.share(), "unavailable");
  assert.deepEqual(log, ["play", "finish", "finish", {}, { text: "Won!" }]);
});

test("clipboard includes the public link and never a local file path", async (t) => {
  globalThis.location = new URL("https://example.org/play");
  let copied;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text) => {
        copied = text;
      },
    },
  });
  t.after(() => {
    delete navigator.clipboard;
  });
  assert.equal(await shareGame("Demo", { text: "12 points" }), "copied");
  assert.equal(copied, "12 points\nhttps://example.org/play");
  globalThis.location = new URL("file:///private/game.html");
  assert.equal(await shareGame("Demo", {}), "unavailable");
});
