import { ACTION_IDS, type ActionId, type Vector2 } from "../protocol.js";

/** Summary of one action since the preceding frame. A short tap can set both pressed and released. */
export interface ActionState {
  /** At least one source started the action. */
  pressed: boolean;
  /** At least one source still holds the action. */
  held: boolean;
  /** The last source released normally. Cancellations appear only in the edge list. */
  released: boolean;
}

/** One transition of a logical action, in arrival order. */
export interface ActionEdge {
  /** Stable action slot shared by all devices. */
  id: ActionId;
  /** How the action started or ended. */
  type: "pressed" | "released" | "cancelled";
}

/** Rates steer the view (+x right, +y down). Deltas follow the pointer. */
export interface CameraFrame {
  /** Whether the input accepts camera gestures. */
  enabled: boolean;
  /** Accumulated pointer rotation in radians. */
  rotateDelta: Vector2;
  /** Continuous rotation in radians per second. Multiply by elapsed seconds once. */
  rotateRate: Vector2;
  /** Pointer displacement divided by scene width and height. */
  panDelta: Vector2;
  /** View movement in scene widths and heights per second. Subtract it when translating content. */
  panRate: Vector2;
  /** Accumulated logarithmic zoom. Multiply magnification by `Math.exp(zoomDelta)`. */
  zoomDelta: number;
}

/** Snapshot for one game update. */
export interface InputFrame {
  /** Combined movement with length at most one. Positive Y points down. */
  movement: Vector2;
  /** Current state and transition flags for all four slots. */
  actions: Record<ActionId, ActionState>;
  /** Ordered transitions, including repeated taps and cancellations. */
  edges: readonly ActionEdge[];
  /** Accumulated gestures and continuous camera rates. */
  camera: CameraFrame;
}

const zero = (): Vector2 => ({ x: 0, y: 0 });
const clamp = (n: number): number => Math.max(-1, Math.min(1, Number.isFinite(n) ? n : 0));

/**
 * Clamp each component to `[-1, 1]` and cap the vector length at one.
 *
 * @param value - Input vector. Nonfinite components become zero.
 * @returns A new vector that preserves smaller analog movements.
 */
export function normalizeVector(value: Vector2): Vector2 {
  const x = clamp(value.x),
    y = clamp(value.y);
  const length = Math.max(1, Math.hypot(x, y));
  return { x: x / length, y: y / length };
}

/** Device-independent state. Multiple sources may hold the same action. */
export class InputState {
  private moves = new Map<string, Vector2>();
  private buttons = new Map<ActionId, Set<string>>();
  private edges: ActionEdge[] = [];
  private rotation = zero();
  private pan = zero();
  private rate = zero();
  private panRate = zero();
  private zoom = 0;
  private enabled = true;

  /** Replace one source's contribution. A zero vector removes it. */
  setMovement(source: string, value: Vector2): void {
    const v = normalizeVector(value);
    if (v.x || v.y) this.moves.set(source, v);
    else this.moves.delete(source);
  }

  /**
   * Track each source separately so releasing one cannot interrupt another.
   *
   * @param id - Logical action slot.
   * @param source - Stable key for the physical press.
   * @param down - Whether the source is held.
   * @param cancelled - Mark a final release as interrupted.
   */
  setAction(id: ActionId, source: string, down: boolean, cancelled = false): void {
    const set = this.buttons.get(id) ?? new Set<string>();
    const wasHeld = set.size > 0;
    if (down) set.add(source);
    else set.delete(source);
    if (set.size) this.buttons.set(id, set);
    else this.buttons.delete(id);
    if (wasHeld !== set.size > 0)
      this.edges.push({ id, type: set.size ? "pressed" : cancelled ? "cancelled" : "released" });
  }

  /** Accumulate gesture changes until the next frame while the camera is enabled. */
  addCamera(delta: { rotate?: Vector2; pan?: Vector2; zoom?: number }): void {
    if (!this.enabled) return;
    if (delta.rotate) {
      this.rotation.x += delta.rotate.x;
      this.rotation.y += delta.rotate.y;
    }
    if (delta.pan) {
      this.pan.x += delta.pan.x;
      this.pan.y += delta.pan.y;
    }
    this.zoom += delta.zoom ?? 0;
  }

  /** Replace continuous rates independently of pointer deltas. Zero vectors stop motion. */
  setCameraRate(rotate: Vector2, pan: Vector2): void {
    if (this.enabled) {
      this.rate = { ...rotate };
      this.panRate = { ...pan };
    }
  }

  /** Clear pending camera motion whenever control changes hands. */
  setCameraEnabled(enabled: boolean): void {
    if (enabled !== this.enabled) {
      this.enabled = enabled;
      this.clearCamera();
    }
  }

  /** Whether camera updates are accepted. */
  get cameraEnabled(): boolean {
    return this.enabled;
  }

  /** Discard pending gestures and stop both rates without changing camera availability. */
  clearCamera(): void {
    this.rotation = zero();
    this.pan = zero();
    this.rate = zero();
    this.panRate = zero();
    this.zoom = 0;
  }

  /** Cancel all active sources without producing normal release edges. */
  cancel(): void {
    this.moves.clear();
    // Preserve cancellation and other pending edges until the next readFrame.
    // A second cancel must not erase an unconsumed cancellation.
    for (const id of this.buttons.keys()) this.edges.push({ id, type: "cancelled" });
    this.buttons.clear();
    this.clearCamera();
  }

  /** Consume transient edges and deltas once per game update. */
  readFrame(): InputFrame {
    const movement = normalizeVector(
      [...this.moves.values()].reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }), zero()),
    );
    // Hand off the current queue intact. A short tap can start and end between reads.
    const edges = this.edges;
    const actions = Object.fromEntries(
      ACTION_IDS.map((id) => [
        id,
        {
          held: this.buttons.has(id),
          pressed: edges.some((edge) => edge.id === id && edge.type === "pressed"),
          released: edges.some((edge) => edge.id === id && edge.type === "released"),
        },
      ]),
    ) as Record<ActionId, ActionState>;
    const camera = {
      enabled: this.enabled,
      rotateDelta: this.rotation,
      rotateRate: { ...this.rate },
      panDelta: this.pan,
      panRate: { ...this.panRate },
      zoomDelta: this.zoom,
    };
    this.edges = [];
    this.rotation = zero();
    this.pan = zero();
    this.zoom = 0;
    return { movement, actions, edges, camera };
  }
}
