import test from "node:test";
import assert from "node:assert/strict";
import { isPadInput, validateInput, validateManifest, isAudioState } from "../dist/protocol.js";
import { InputState } from "../dist/input/state.js";
import { localizedGame, messagesFor, registerMessages, textDirection } from "../dist/i18n.js";

test("mouse actions require explicit boolean configuration", () => {
  assert.doesNotThrow(() => validateInput({ mouseActions: true, actions: ["Jump", "Fire"] }));
  assert.throws(() => validateInput({ mouseActions: "false" }), /mouseActions/);
});

test("action labels are contiguous and limited to four", () => {
  for (const actions of [[], ["Jump"], ["Jump", "Dash", "Fire", "Use"]])
    assert.doesNotThrow(() => validateInput({ actions }));
  for (const actions of [Array(2), [""], ["a", null], ["a", "b", "c", "d", "e"], { 1: "Jump" }])
    assert.throws(() => validateInput({ actions }));
  assert.throws(() => validateInput({ movement: { type: "joystick", axis: "horizontal" } }));
  assert.throws(() => validateInput({ camera: { type: "orbit", showJoystick: "false" } }));
});

test("manifest entry rejects traversal and external URLs", () => {
  const base = {
    schemaVersion: 1,
    id: "9156764f-0db4-480c-9d7e-c7a3e01d28d7",
    name: "test-game",
    title: "Test Game",
    description: "Play a game.",
    version: "0.1.0",
    entry: "index.html",
  };
  validateManifest(base);
  for (const key of ["title", "description"]) {
    assert.throws(() => validateManifest({ ...base, [key]: " " }));
    assert.throws(() => validateManifest({ ...base, translations: { es: { [key]: 123 } } }));
  }
  for (const id of ["test-game", "", "00000000-0000-0000-0000-000000000000"]) {
    assert.throws(() => validateManifest({ ...base, id }));
  }
  for (const name of ["", "A Game", "a--b", "../bad", "a/b"]) {
    assert.throws(() => validateManifest({ ...base, name }));
  }
  assert.equal(localizedGame(base, "en").title, "Test Game");
  assert.equal(
    localizedGame({ ...base, translations: { en: { title: "My BRAND" } } }, "fr").title,
    "My BRAND",
  );
  for (const entry of [
    "../index.html",
    "https://evil.test/index.html",
    "/index.html",
    "foo/%2e%2e/index.html",
  ])
    assert.throws(() => validateManifest({ ...base, entry }));
  assert.throws(() =>
    validateManifest({
      ...base,
      input: { actions: ["Jump"] },
      translations: { es: { actions: ["A", "B"] } },
    }),
  );
});

test("multi-source action edges are consumed without losing short taps", () => {
  const state = new InputState();
  state.setAction("action1", "keyboard", true);
  state.setAction("action1", "touch", true);
  state.setAction("action1", "keyboard", false);
  assert.equal(state.readFrame().actions.action1.held, true);
  state.setAction("action1", "touch", false);
  state.setAction("action1", "touch", true);
  state.setAction("action1", "touch", false);
  const frame = state.readFrame();
  assert.deepEqual(
    frame.edges.map((e) => e.type),
    ["released", "pressed", "released"],
  );
  assert.deepEqual(frame.actions.action1, { held: false, pressed: true, released: true });
  assert.equal(state.readFrame().edges.length, 0);
});

test("cancel never emits a normal release", () => {
  const state = new InputState();
  state.setAction("action1", "touch", true);
  state.setMovement("touch", { x: 1, y: 1 });
  state.addCamera({ zoom: 1 });
  state.cancel();
  const frame = state.readFrame();
  assert.deepEqual(frame.movement, { x: 0, y: 0 });
  assert.deepEqual(frame.edges, [
    { id: "action1", type: "pressed" },
    { id: "action1", type: "cancelled" },
  ]);
  assert.equal(frame.actions.action1.released, false);
  assert.equal(frame.camera.zoomDelta, 0);
});

test("camera deltas consume, rates persist, lock clears both", () => {
  const state = new InputState();
  state.addCamera({ rotate: { x: 1, y: 2 }, zoom: 0.5 });
  state.setCameraRate({ x: 2, y: 3 }, { x: 0, y: 0 });
  assert.equal(state.readFrame().camera.zoomDelta, 0.5);
  assert.deepEqual(state.readFrame().camera.rotateRate, { x: 2, y: 3 });
  state.setCameraEnabled(false);
  state.addCamera({ zoom: 10 });
  assert.equal(state.readFrame().camera.zoomDelta, 0);
  assert.deepEqual(state.readFrame().camera.rotateRate, { x: 0, y: 0 });
});

test("localization falls back per field and preserves action slots", () => {
  const game = {
    schemaVersion: 1,
    id: "9156764f-0db4-480c-9d7e-c7a3e01d28d7",
    name: "test",
    title: "Test Game",
    description: "Play a game.",
    version: "1",
    entry: "index.html",
    input: { actions: ["Jump"] },
    translations: { es: { actions: ["Saltar"] }, "es-MX": { title: "Juego" } },
  };
  assert.deepEqual(localizedGame(game, "es-MX"), {
    title: "Juego",
    description: "Play a game.",
    input: { actions: ["Saltar"] },
  });
  assert.equal(messagesFor("zh-CN").pause, "暂停");
  assert.equal(messagesFor("fr-FR").pause, "Pause");
  registerMessages("ar", { pause: "إيقاف مؤقت" });
  assert.equal(messagesFor("ar-EG").pause, "إيقاف مؤقت");
  assert.equal(textDirection("ar"), "rtl");
});

test("volume validation rejects NaN and out of range", () => {
  assert.equal(isAudioState({ volume: 0.5, muted: true }), true);
  for (const volume of [NaN, Infinity, -1, 1.1, "1"])
    assert.equal(isAudioState({ volume, muted: false }), false);
});

test("a second cancellation preserves pending cancelled edges", () => {
  const state = new InputState();
  state.setAction("action1", "keyboard", true);
  state.cancel();
  state.cancel();
  const frame = state.readFrame();
  assert.deepEqual(frame.edges, [
    { id: "action1", type: "pressed" },
    { id: "action1", type: "cancelled" },
  ]);
  assert.equal(frame.actions.action1.held, false);
  assert.equal(frame.actions.action1.released, false);
  assert.deepEqual(state.readFrame().edges, []);
});

test("cancellation retains earlier ordered short taps", () => {
  const state = new InputState();
  state.setAction("action1", "keyboard", true);
  state.setAction("action1", "keyboard", false);
  state.setAction("action2", "keyboard", true);
  state.cancel();
  state.cancel();
  assert.deepEqual(state.readFrame().edges, [
    { id: "action1", type: "pressed" },
    { id: "action1", type: "released" },
    { id: "action2", type: "pressed" },
    { id: "action2", type: "cancelled" },
  ]);
});

test("the pad channel accepts only finite unit vectors and explicit slot transitions", () => {
  assert.equal(isPadInput({ x: 0, y: -1 }), true);
  assert.equal(isPadInput({ action: "action4", down: true, cancelled: false }), true);
  for (const invalid of [
    null,
    { x: NaN, y: 0 },
    { x: 1, y: 1 },
    { action: "action5", down: true, cancelled: false },
    { action: "action1", down: 1, cancelled: false },
  ])
    assert.equal(isPadInput(invalid), false);
});
