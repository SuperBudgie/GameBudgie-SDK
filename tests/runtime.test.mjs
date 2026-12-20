import test from "node:test";
import assert from "node:assert/strict";
import { createGameSDK } from "../dist/sdk.js";

const manifest = { schemaVersion: 1, id: "sample", title: "Demo", version: "1", entry: "index.html" };
const snapshot = (paused) => ({
  type: "state",
  state: { paused, audio: { muted: false, volume: 0.5 }, locale: "en" },
});
function setup(overrides = {}) {
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.window = new EventTarget();
  const log = [];
  let emit;
  const sdk = createGameSDK({
    manifest,
    adapter: {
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
  });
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
  assert.equal(data.get("gamebudgie:storage:sample:a"), "null");
  assert.equal(await sdk.storage.get("a"), null);
  await sdk.storage.remove("a");
  assert.equal(await sdk.storage.get("a"), undefined);
  data.set("gamebudgie:storage:sample:a", "{");
  await assert.rejects(sdk.storage.get("a"), { code: "STORAGE_READ_FAILED" });
  await assert.rejects(sdk.storage.set("bad", 1), { code: "STORAGE_WRITE_FAILED" });
  for (const value of [undefined, 1n, "界".repeat(90000)])
    await assert.rejects(sdk.storage.set("a", value), { code: "STORAGE_INVALID_VALUE" });
  sdk.dispose();
});
