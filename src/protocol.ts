/** Stable logical action IDs, independent of display labels and device layout. */
export const ACTION_IDS = ["action1", "action2", "action3", "action4"] as const;

/** Stable slot identifier used in input frames. */
export type ActionId = (typeof ACTION_IDS)[number];

/** Physical key codes and display labels shared by the input handler and both controller layouts. */
export const ACTION_BINDINGS = {
  action1: { symbol: "A", code: "Space", key: "Space" },
  action2: { symbol: "X", code: "KeyJ", key: "J" },
  action3: { symbol: "Y", code: "KeyK", key: "K" },
  action4: { symbol: "B", code: "ShiftLeft", key: "Shift" },
} as const satisfies Record<ActionId, { symbol: string; code: string; key: string }>;

/** Gesture mode. Free look excludes wheel and pinch zoom. */
export type CameraType = "pan-zoom" | "orbit" | "free-look";

/** Zero to four contiguous labels in action slot order. */
export type ActionLabels =
  | readonly []
  | readonly [string]
  | readonly [string, string]
  | readonly [string, string, string]
  | readonly [string, string, string, string];

/** Optional controls declared by a game. */
export interface InputConfig {
  /** On-screen movement control style. */
  movement?: "joystick" | "dpad";
  /** Labels ordered from `action1` through `action4`. */
  actions?: ActionLabels;
  /** Camera gesture mode for scene input. */
  camera?: { type: CameraType };
}

/** A pair of components whose units depend on the input channel. */
export interface Vector2 {
  /** Horizontal component. */
  x: number;
  /** Vertical component. */
  y: number;
}

/** Player audio preferences shared with the game. */
export interface AudioState {
  /** Finite gain from zero to one. */
  volume: number;
  /** Silence playback while retaining the selected volume. */
  muted: boolean;
}

/** Game metadata and controls loaded by the player and SDK. */
export interface GameManifest {
  /** Static resources to verify during packaging. */
  assets?: string[];
  /** Local preview image relative to the game directory. */
  cover?: string;
  /** Local muted preview clip relative to the game directory. */
  video?: string;
  /** Optional capabilities require a documented game fallback. */
  capabilities?: Record<string, { required: true } | { required: false; fallback: string }>;
  /** Manifest format revision. */
  schemaVersion: 1;
  /** Stable UUID v4 assigned at creation. Used to scope saved data. */
  readonly id: string;
  /** Portable slug, independent of the ID and localized display names. */
  name: string;
  /** Default English page title and player label. */
  title: string;
  /** English summary used by page metadata and game listings. */
  description: string;
  /** Game release identifier. */
  version: string;
  /** Relative HTML path inside the game directory. */
  entry: string;
  /** Controls shared by every translation. */
  input?: InputConfig;
  /** Locale-specific page metadata and labels. Translated actions must preserve slot count and order. */
  translations?: Record<string, { title?: string; description?: string; actions?: ActionLabels }>;
}

/** Wire format revision shared by the player and game. */
export const PROTOCOL_VERSION = 1;

/** Check for a non-null object that is not an array. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function assertKeys(value: Record<string, unknown>, allowed: string[]): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error("Unknown field: " + key);
}

/**
 * Validate action labels in slot order.
 *
 * @param value - Candidate array from the manifest or a translation.
 * @throws An error for missing slots, blank labels or more than four actions.
 */
export function validateActions(value: unknown): asserts value is ActionLabels {
  if (!Array.isArray(value) || value.length > 4) throw new Error("actions must contain zero to four labels");
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i) || !nonempty(value[i]))
      throw new Error("Invalid action label at index " + i);
  }
}

/**
 * Validate control names, action slots and camera settings.
 *
 * @param value - Candidate input configuration.
 * @throws An error for unsupported fields or invalid values.
 */
export function validateInput(value: unknown): asserts value is InputConfig {
  if (!isRecord(value)) throw new Error("input must be an object");
  assertKeys(value, ["movement", "actions", "camera"]);
  if (value.movement !== undefined && value.movement !== "joystick" && value.movement !== "dpad")
    throw new Error("Invalid movement");
  if (value.actions !== undefined) validateActions(value.actions);
  if (value.camera !== undefined) {
    if (!isRecord(value.camera)) throw new Error("Invalid camera");
    assertKeys(value.camera, ["type"]);
    if (
      !["pan-zoom", "orbit", "free-look"].includes(String(value.camera.type)) ||
      typeof value.camera.type !== "string"
    )
      throw new Error("Invalid camera type");
  }
}

/** Check the shared slug contract for CLI arguments and manifest names. */
export function isGameName(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

const gameIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Validate the manifest before loading a game.
 *
 * @param value - Candidate manifest, typically parsed from JSON.
 * @throws An error for invalid metadata, entry paths, controls or translations.
 */
export function validateManifest(value: unknown): asserts value is GameManifest {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    !nonempty(value.id) ||
    !gameIdPattern.test(value.id) ||
    !isGameName(value.name) ||
    !nonempty(value.title) ||
    !nonempty(value.description) ||
    !nonempty(value.version) ||
    !nonempty(value.entry) ||
    !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.html$/.test(value.entry)
  )
    throw new Error("Invalid game manifest");
  if (
    value.assets !== undefined &&
    (!Array.isArray(value.assets) ||
      !value.assets.every(
        (path) =>
          nonempty(path) &&
          /^[a-zA-Z0-9_.\/-]+$/.test(path) &&
          !path.split("/").some((part) => !part || part === "." || part === ".."),
      ))
  )
    throw new Error("Invalid asset path");
  for (const key of ["cover", "video"] as const) {
    const path = value[key];
    if (path === undefined) continue;
    const extension = key === "cover" ? /\.(png|jpe?g|webp|svg)$/i : /\.(mp4|webm)$/i;
    if (
      typeof path !== "string" ||
      !/^[a-zA-Z0-9_.\/-]+$/.test(path) ||
      path.split("/").some((part) => !part || part === "." || part === "..") ||
      !extension.test(path)
    )
      throw new Error("Invalid preview " + key);
  }
  if (value.capabilities !== undefined) {
    if (!isRecord(value.capabilities)) throw new Error("Invalid capabilities");
    for (const spec of Object.values(value.capabilities))
      if (
        !isRecord(spec) ||
        (spec.required !== true && (spec.required !== false || !nonempty(spec.fallback)))
      )
        throw new Error("Invalid capability or missing fallback");
  }
  if (value.input !== undefined) validateInput(value.input);
  // Translations may rename an action but cannot add or remove a logical slot.
  const count = (value.input as InputConfig | undefined)?.actions?.length ?? 0;
  if (value.translations !== undefined) {
    if (!isRecord(value.translations)) throw new Error("Invalid translations");
    for (const [locale, translation] of Object.entries(value.translations)) {
      try {
        Intl.getCanonicalLocales(locale);
      } catch {
        throw new Error("Invalid locale: " + locale);
      }
      if (!isRecord(translation)) throw new Error("Invalid translation");
      for (const field of ["title", "description"] as const) {
        if (translation[field] !== undefined && !nonempty(translation[field]))
          throw new Error("Invalid translated " + field);
      }
      if (translation.actions !== undefined) {
        validateActions(translation.actions);
        if (translation.actions.length !== count)
          throw new Error("Translated actions must preserve the original action count");
      }
    }
  }
}

/** Check the volume range and mute flag of an incoming audio preference. */
export function isAudioState(value: unknown): value is AudioState {
  return (
    isRecord(value) &&
    typeof value.volume === "number" &&
    Number.isFinite(value.volume) &&
    value.volume >= 0 &&
    value.volume <= 1 &&
    typeof value.muted === "boolean"
  );
}

/** Complete player state sent to the game for the current session. */
export interface HostState {
  /** Whether the host requests suspension. */
  paused: boolean;
  /** Current volume and mute preference. */
  audio: AudioState;
  /** Requested UI language. */
  locale: string;
}

/** Check the fields of a player state message before applying it. */
export function isHostState(value: unknown): value is HostState {
  return (
    isRecord(value) &&
    typeof value.paused === "boolean" &&
    isAudioState(value.audio) &&
    typeof value.locale === "string"
  );
}

/** Message wrapper shared by the game and player. */
export interface Envelope {
  /** Protocol revision. */
  version: 1;
  /** Identifier issued for the current game load. */
  session: string;
  /** Message name that determines how to interpret the payload. */
  type: string;
  /** Message-specific data requiring separate validation. */
  payload?: unknown;
}

/**
 * Check the protocol revision, session and message name.
 *
 * @remarks Callers must also check the sender window, origin and message-specific payload.
 * @param value - Incoming message data.
 * @param session - Identifier of the active game load.
 * @returns Whether the wrapper matches the current protocol and session.
 */
export function isEnvelope(value: unknown, session: string): value is Envelope {
  return (
    isRecord(value) &&
    value.version === PROTOCOL_VERSION &&
    value.session === session &&
    typeof value.type === "string"
  );
}

/** Reject malformed outcomes and unexpected fields before forwarding untrusted data. */
export function isResult(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.outcome === "string" &&
    ["win", "loss", "complete"].includes(value.outcome) &&
    Object.entries(value).every(
      ([key, v]) =>
        key === "outcome" || (["score", "level", "durationMs"].includes(key) && Number.isFinite(v)),
    )
  );
}

/** Terminal failure for one game session. */
export type GameFailure = { phase: "initialization" | "load" | "play"; code: string; message: string };

/** Validate an untrusted frame failure before notifying the host. */
export function isGameFailure(value: unknown): value is GameFailure {
  return (
    isRecord(value) &&
    Object.keys(value).length === 3 &&
    (value.phase === "initialization" || value.phase === "load" || value.phase === "play") &&
    typeof value.code === "string" &&
    /^[A-Z_]{1,64}$/.test(value.code) &&
    typeof value.message === "string" &&
    value.message.length <= 512
  );
}

/** Transient desktop controls use the same slots as in-game touch controls. */
export type PadInput = (Vector2 | { action: ActionId; down: boolean; cancelled: boolean }) & {
  /** Untagged messages come from the virtual pad, including older hosts. */
  source?: "keyboard";
};

/** Validate untrusted input before forwarding it across the adapter boundary. */
export function isPadInput(v: unknown): v is PadInput {
  if (!isRecord(v) || (v.source !== undefined && v.source !== "keyboard")) return false;
  if ("action" in v)
    return (
      ACTION_IDS.some((id) => id === v.action) &&
      typeof v.down === "boolean" &&
      typeof v.cancelled === "boolean"
    );
  return typeof v.x === "number" && typeof v.y === "number" && Math.hypot(v.x, v.y) <= 1.000001;
}

const movementKeys: Record<string, Vector2> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/** Resolve only keys declared by this game, whether the frame or the host has focus. */
export function keyboardBinding(
  config: InputConfig,
  physicalCode: string,
): { action?: ActionId } | undefined {
  const movement = config.movement && Object.hasOwn(movementKeys, physicalCode);
  // Normalize only the lookup. Each Shift key must release its own physical press.
  const code = physicalCode === "ShiftRight" ? "ShiftLeft" : physicalCode;
  const action = ACTION_IDS.find((id, index) => config.actions?.[index] && ACTION_BINDINGS[id].code === code);
  if (!movement && !action) return;
  return { action };
}

/** Combine physical aliases using the same directional rules as the touch controls. */
export function keyboardMovement(codes: Iterable<string>, mode: InputConfig["movement"]): Vector2 {
  // Aliases represent the same direction; pressing W and Up must not increase speed.
  const directions = [...codes]
    .map((code) => movementKeys[code])
    .filter((direction): direction is Vector2 => direction !== undefined);
  const v = {
    x: Number(directions.some((d) => d.x > 0)) - Number(directions.some((d) => d.x < 0)),
    y: Number(directions.some((d) => d.y > 0)) - Number(directions.some((d) => d.y < 0)),
  };
  if (mode === "dpad") {
    // Match the touch D-pad's dominant-axis rule (horizontal wins a tie).
    if (Math.abs(v.x) >= Math.abs(v.y)) v.y = 0;
    else v.x = 0;
  }
  const scale = Math.max(1, Math.hypot(v.x, v.y));
  return { x: v.x / scale, y: v.y / scale };
}
