import { execFileSync } from "node:child_process";
import { GameRuntime } from "../dist/runtime.js";
import test from "node:test";
import assert from "node:assert/strict";
import { connectGame } from "../dist/sdk.js";

const manifest = {
  schemaVersion: 1,
  id: "14b30256-d9ad-47ac-91dd-4f03870c69e3",
  name: "demo",
  title: "Test Game",
  description: "Play a game.",
  version: "1",
  entry: "index.html",
};
const snapshot = (paused) => ({
  type: "state",
  state: { paused, audio: { muted: false, volume: 0.5 }, locale: "en" },
});
function setup(overrides = {}) {
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.window = new EventTarget();
  const log = [];
  let emit;
  const sdk = new GameRuntime(
    { manifest },
    {
      async initialize(send) {
        emit = send;
        send(snapshot(false));
      },
      ready: () => log.push("ready"),
      start: () => log.push("start"),
      stop: () => log.push("stop"),
      dispose: () => log.push("dispose"),
      ...overrides,
    },
  );
  return { sdk, log, host: (paused) => emit(snapshot(paused)) };
}
test("ordered updates during initialization and idempotent intent", async () => {
  const { sdk, log, host } = setup();
  sdk.start();
  sdk.ready();
  sdk.ready();
  host(true);
  await sdk.initialization;
  assert.deepEqual(log, ["ready"]);
  host(false);
  sdk.start();
  host(true);
  sdk.stop();
  host(false);
  assert.deepEqual(log, ["ready", "start", "stop"]);
  sdk.dispose();
  host(true);
  sdk.dispose();
  assert.deepEqual(log, ["ready", "start", "stop", "dispose"]);
});
test("missing snapshot, failure and uncooperative initialization release resources once", async () => {
  for (const initialize of [
    async () => {},
    async () => {
      throw new Error("offline");
    },
    () => {
      throw new Error("sync");
    },
  ]) {
    const { sdk, log } = setup({ initialize });
    await assert.rejects(sdk.initialization);
    assert.deepEqual(log, ["dispose"]);
  }
  let late;
  const { sdk, log } = setup({
    initialize(send) {
      late = send;
      return new Promise(() => {});
    },
  });
  sdk.dispose();
  await assert.rejects(sdk.initialization, { name: "AbortError" });
  late(snapshot(false));
  assert.equal(sdk.paused, true);
  assert.deepEqual(log, ["dispose"]);
});
test("hidden, ad and gameplay intent are independent", async () => {
  const pending = Promise.withResolvers();
  const { sdk, log } = setup({ isAdSupported: () => true, showAd: () => pending.promise });
  await sdk.initialization;
  sdk.ready();
  sdk.start();
  function hide(hidden) {
    globalThis.document.hidden = hidden;
    globalThis.document.dispatchEvent(new Event("visibilitychange"));
  }
  hide(true);
  const result = sdk.ads.show("rewarded");
  assert.equal(await sdk.ads.show("rewarded"), "unavailable");
  sdk.stop();
  pending.resolve("completed");
  assert.equal(await result, "completed");
  assert.ok(sdk.paused);
  hide(false);
  assert.deepEqual(log, ["ready", "start", "stop"]);
  sdk.dispose();
});
test("timeout and disposal ignore late rewards and never clear host pause", async () => {
  for (const dispose of [false, true]) {
    const pending = Promise.withResolvers();
    const { sdk, host } = setup({
      adTimeoutMs: 10,
      isAdSupported: () => true,
      showAd: () => pending.promise,
    });
    await sdk.initialization;
    const result = sdk.ads.show("rewarded");
    host(true);
    if (dispose) sdk.dispose();
    assert.equal(await result, "failed");
    pending.resolve("completed");
    assert.equal(await sdk.ads.show("rewarded"), "unavailable");
    assert.ok(sdk.paused);
    sdk.dispose();
  }
});
test("storage preserves null and namespace and distinguishes failures", async () => {
  const { sdk: empty } = setup();
  await empty.initialization;
  await assert.rejects(empty.storage.get("a"), { code: "STORAGE_UNAVAILABLE" });
  empty.dispose();
  const data = new Map();
  const { sdk } = setup({
    async getItem(k) {
      return data.get(k) ?? null;
    },
    async setItem(k, v) {
      if (k.endsWith("bad")) throw Error();
      data.set(k, v);
    },
    async removeItem(k) {
      data.delete(k);
    },
  });
  await sdk.initialization;
  await sdk.storage.set("a", null);
  assert.equal(data.get("gamebudgie:storage:14b30256-d9ad-47ac-91dd-4f03870c69e3:a"), "null");
  assert.equal(await sdk.storage.get("a"), null);
  await sdk.storage.remove("a");
  assert.equal(await sdk.storage.get("a"), undefined);
  data.set("gamebudgie:storage:14b30256-d9ad-47ac-91dd-4f03870c69e3:a", "{");
  await assert.rejects(sdk.storage.get("a"), { code: "STORAGE_READ_FAILED" });
  await assert.rejects(sdk.storage.set("bad", 1), { code: "STORAGE_WRITE_FAILED" });
  for (const value of [undefined, 1n, "界".repeat(90000)])
    await assert.rejects(sdk.storage.set("a", value), { code: "STORAGE_INVALID_VALUE" });
  sdk.dispose();
});
test("throwing notifications cannot strand ads or cleanup", { timeout: 1000 }, async () => {
  const { sdk, log } = setup({
    start() {
      throw Error("restart");
    },
    stop() {
      throw Error("stop");
    },
    dispose() {
      log.push("dispose");
      throw Error("dispose");
    },
    isAdSupported: () => true,
    async showAd() {
      return "completed";
    },
  });
  await sdk.initialization;
  sdk.addEventListener("dispose", () => log.push("event"));
  sdk.ready();
  sdk.start();
  assert.equal(await sdk.ads.show("rewarded"), "completed");
  sdk.dispose();
  sdk.dispose();
  assert.deepEqual(log, ["ready", "dispose", "event"]);
});
test("timed out presentation needs explicit closure", async () => {
  let close;
  const { sdk } = setup({
    adTimeoutMs: 5,
    isAdSupported: () => true,
    showAd(_type, _signal, confirm) {
      close = confirm;
      return new Promise(() => {});
    },
  });
  await sdk.initialization;
  assert.equal(await sdk.ads.show("rewarded"), "failed");
  assert.equal(sdk.ads.state, "closure-unknown");
  assert.ok(sdk.paused);
  close();
  assert.equal(sdk.ads.state, "available");
  assert.equal(sdk.paused, false);
  sdk.dispose();
});
test("storage and factory wait for initialization and support abort", async () => {
  let writes = 0;
  const { sdk } = setup({
    initialize: () => new Promise(() => {}),
    getItem() {},
    setItem() {
      writes++;
    },
    removeItem() {},
  });
  await assert.rejects(sdk.storage.set("x", 1), { code: "STORAGE_UNAVAILABLE" });
  assert.equal(writes, 0);
  sdk.dispose();
  await assert.rejects(sdk.initialization);
  const controller = new AbortController();
  const pending = connectGame(
    {
      onLoad() {},
      onPlay() {},
      onPause() {},
      onVolumeChange() {},
      onDispose() {},
      manifest,
      signal: controller.signal,
    },
    { initialize: () => new Promise(() => {}), dispose() {} },
  );
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
test("one game instance survives preload, playback and teardown", async () => {
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, getElementById: () => ({}) });
  globalThis.window = new EventTarget();
  const seen = [],
    log = [];
  let emit;
  const game = await connectGame(
    {
      manifest,
      async onLoad(game) {
        seen.push(game);
        assert.ok(game.paused);
        assert.equal(game.input.readFrame().movement.x, 0);
        log.push("load");
      },
      onPlay(game) {
        seen.push(game);
        log.push("play");
      },
      onPause(game) {
        seen.push(game);
        log.push("pause");
      },
      onVolumeChange(game, volume, muted) {
        seen.push(game);
        log.push(muted ? "mute" : volume);
      },
      onDispose(game) {
        seen.push(game);
        log.push("dispose");
      },
    },
    {
      async initialize(send) {
        emit = send;
        send(snapshot(true));
      },
      ready() {
        log.push("ready");
      },
      start() {},
      stop() {},
      dispose() {},
    },
  );
  assert.deepEqual(log, ["load", "mute", "ready"]);
  emit(snapshot(false));
  emit(snapshot(false));
  emit(snapshot(true));
  emit(snapshot(false));
  game.dispose();
  game.dispose();
  assert.deepEqual(log, ["load", "mute", "ready", 0.5, "play", "mute", "pause", 0.5, "play", "dispose"]);
  assert.ok(seen.every((item) => item === game));
});
test("abort during load releases partial game without play", async () => {
  const controller = new AbortController();
  const log = [];
  const result = connectGame(
    {
      manifest,
      signal: controller.signal,
      onLoad() {
        controller.abort();
        return new Promise(() => {});
      },
      onDispose() {
        log.push("dispose");
      },
      onPlay() {
        log.push("play");
      },
      onPause() {},
      onVolumeChange() {},
    },
    {
      async initialize(send) {
        send(snapshot(false));
      },
      dispose() {},
    },
  );
  await assert.rejects(result, { name: "AbortError" });
  assert.deepEqual(log, ["dispose"]);
});

for (const preload of [false, true, "resume-in-ready"])
  test("play succeeds before reporting, preload=" + preload, async () => {
    globalThis.document = Object.assign(new EventTarget(), { hidden: false, getElementById: () => ({}) });
    globalThis.window = new EventTarget();
    const log = [];
    let send;
    const game = await connectGame(
      {
        manifest,
        onLoad(game) {
          assert.equal(game.input.readFrame().camera.enabled, false);
          assert.equal(game.input.camera.getEnabled(), false);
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
        async initialize(listener) {
          send = listener;
          send(snapshot(Boolean(preload)));
        },
        ready() {
          log.push("ready");
          if (preload === "resume-in-ready") send(snapshot(false));
        },
        start() {
          log.push("start");
        },
        stop() {
          log.push("stop");
        },
        dispose() {},
      },
    );
    send(snapshot(false));
    send(snapshot(true));
    send(snapshot(false));
    assert.deepEqual(log, ["ready", "play", "start", "stop", "pause", "play", "start"]);
    game.dispose();
  });
for (const phase of ["initialization", "load", "play", "resume", "asyncPlay", "asyncResume"])
  test("reports terminal failure during " + phase, async () => {
    globalThis.document = Object.assign(new EventTarget(), { hidden: false, getElementById: () => ({}) });
    globalThis.window = new EventTarget();
    const log = [];
    let send;
    const pending = connectGame(
      {
        manifest,
        onLoad() {
          if (phase === "load") throw Error("load");
        },
        onPlay() {
          if (phase.startsWith("async")) return Promise.reject(Error("async play"));
          throw Error("play");
        },
        onPause() {},
        onDispose() {},
      },
      {
        async initialize(listener) {
          if (phase === "initialization") throw Error("init");
          send = listener;
          send(snapshot(phase === "resume" || phase === "asyncResume"));
        },
        ready() {},
        start() {
          log.push("start");
        },
        stop() {},
        failure(event) {
          log.push(event.phase);
        },
        dispose() {
          log.push("dispose");
        },
      },
    );
    if (phase === "resume" || phase === "asyncResume") {
      await pending;
      send(snapshot(false));
    } else await assert.rejects(pending);
    assert.deepEqual(log, [
      phase === "resume" || phase === "asyncResume" ? "play" : phase === "asyncPlay" ? "play" : phase,
      "dispose",
    ]);
  });

for (const name of ["onPause", "onDispose", "onVolumeChange", "onLocaleChange"])
  test("rejects async " + name + " without leaking a rejection", async (t) => {
    globalThis.document = Object.assign(new EventTarget(), { hidden: false, getElementById: () => ({}) });
    globalThis.window = new EventTarget();
    const errors = t.mock.method(console, "error", () => {});
    const log = [];
    let send,
      armed = false;
    const game = await connectGame(
      {
        manifest,
        async onLoad() {},
        onPlay() {},
        onPause() {},
        onDispose() {},
        [name]() {
          if (armed) return Promise.reject(Error(name));
        },
      },
      {
        async initialize(listener) {
          send = listener;
          send(snapshot(false));
        },
        ready() {},
        start() {},
        stop() {},
        failure(event) {
          log.push(event.code);
        },
        dispose() {
          log.push("disposed");
        },
      },
    );
    armed = true;
    const event = snapshot(name === "onPause");
    if (name === "onVolumeChange") event.state.audio.volume = 0.2;
    if (name === "onLocaleChange") event.state.locale = "es";
    if (name === "onDispose") game.dispose();
    else send(event);
    await new Promise((resolve) => setImmediate(resolve));
    if (name === "onDispose") {
      assert.equal(errors.mock.calls[0].arguments[0].message, "onDispose must be synchronous");
      assert.deepEqual(log, ["disposed"]);
    } else assert.deepEqual(log, ["PLAY_FAILED", "disposed"]);
  });

test("published callback types accept void functions and reject promises in strict mode", () => {
  execFileSync(process.execPath, [
    "node_modules/typescript/bin/tsc",
    "--strict",
    "--noEmit",
    "--skipLibCheck",
    "--module",
    "nodenext",
    "tests/callbacks.mts",
  ]);
});
