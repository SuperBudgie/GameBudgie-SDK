/** Stable logical action IDs, independent of display labels and device layout. */
export const ACTION_IDS = ["action1", "action2", "action3", "action4"] as const;
export type ActionId = typeof ACTION_IDS[number];
export type CameraType = "pan-zoom" | "orbit" | "free-look";
export type ActionLabels = readonly [] | readonly [string] | readonly [string, string] | readonly [string, string, string] | readonly [string, string, string, string];
export interface InputConfig {
  movement?: "joystick" | "dpad";
  actions?: ActionLabels;
  camera?: { type: CameraType; showJoystick?: boolean };
}
export interface Vector2 { x: number; y: number }
export interface AudioState { volume: number; muted: boolean }
export interface GameManifest {
  schemaVersion: 1;
  id: string;
  title: string;
  version: string;
  entry: string;
  input?: InputConfig;
  translations?: Record<string, { title?: string; actions?: ActionLabels }>;
}
export const PROTOCOL_VERSION = 1;
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
function assertKeys(value: Record<string, unknown>, allowed: string[]): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error("Unknown field: " + key);
}
/** Reject sparse arrays, empty labels and more than four actions. */
export function validateActions(value: unknown): asserts value is ActionLabels {
  if (!Array.isArray(value) || value.length > 4) throw new Error("actions must contain zero to four labels");
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i) || !nonempty(value[i])) throw new Error("Invalid action label at index " + i);
  }
}
export function validateInput(value: unknown): asserts value is InputConfig {
  if (!isRecord(value)) throw new Error("input must be an object");
  assertKeys(value, ["movement", "actions", "camera"]);
  if (value.movement !== undefined && value.movement !== "joystick" && value.movement !== "dpad") throw new Error("Invalid movement");
  if (value.actions !== undefined) validateActions(value.actions);
  if (value.camera !== undefined) {
    if (!isRecord(value.camera)) throw new Error("Invalid camera");
    assertKeys(value.camera, ["type", "showJoystick"]);
    if (!["pan-zoom", "orbit", "free-look"].includes(String(value.camera.type)) ||
        typeof value.camera.type !== "string") throw new Error("Invalid camera type");
    if (value.camera.showJoystick !== undefined && typeof value.camera.showJoystick !== "boolean") throw new Error("Invalid showJoystick");
  }
}
/** Restrict entries to portable, relative HTML paths; no URLs or traversal. */
export function validateManifest(value: unknown): asserts value is GameManifest {
  if (!isRecord(value) || value.schemaVersion !== 1 || !nonempty(value.id) ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.id) || !nonempty(value.title) ||
      !nonempty(value.version) || !nonempty(value.entry) ||
      !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.html$/.test(value.entry)) throw new Error("Invalid game manifest");
  if (value.input !== undefined) validateInput(value.input);
  const count = (value.input as InputConfig | undefined)?.actions?.length ?? 0;
  if (value.translations !== undefined) {
    if (!isRecord(value.translations)) throw new Error("Invalid translations");
    for (const [locale, translation] of Object.entries(value.translations)) {
      try { Intl.getCanonicalLocales(locale); } catch { throw new Error("Invalid locale: " + locale); }
      if (!isRecord(translation)) throw new Error("Invalid translation");
      if (translation.title !== undefined && !nonempty(translation.title)) throw new Error("Invalid translated title");
      if (translation.actions !== undefined) {
        validateActions(translation.actions);
        if (translation.actions.length !== count) throw new Error("Translated actions must preserve the original action count");
      }
    }
  }
}
export function isAudioState(value: unknown): value is AudioState {
  return isRecord(value) && typeof value.volume === "number" && Number.isFinite(value.volume) &&
    value.volume >= 0 && value.volume <= 1 && typeof value.muted === "boolean";
}
export interface HostState { paused: boolean; audio: AudioState; locale: string; cameraJoystick?: boolean }
export function isHostState(value: unknown): value is HostState {
  return isRecord(value) && typeof value.paused === "boolean" && isAudioState(value.audio) &&
    typeof value.locale === "string" && (value.cameraJoystick === undefined || typeof value.cameraJoystick === "boolean");
}
export interface Envelope { version: 1; session: string; type: string; payload?: unknown }
export function isEnvelope(value: unknown, session: string): value is Envelope {
  return isRecord(value) && value.version === PROTOCOL_VERSION && value.session === session && typeof value.type === "string";
}
