import { ACTION_IDS, type ActionId, type Vector2 } from "../protocol.js";
export interface ActionState { pressed: boolean; held: boolean; released: boolean }
export interface ActionEdge { id: ActionId; type: "pressed" | "released" | "cancelled" }
export interface CameraFrame {
  enabled: boolean;
  rotateDelta: Vector2; rotateRate: Vector2;
  panDelta: Vector2; panRate: Vector2;
  zoomDelta: number;
}
export interface InputFrame {
  movement: Vector2;
  actions: Record<ActionId, ActionState>;
  edges: readonly ActionEdge[];
  camera: CameraFrame;
}
const zero = (): Vector2 => ({ x: 0, y: 0 });
const clamp = (n: number): number => Math.max(-1, Math.min(1, Number.isFinite(n) ? n : 0));
export function normalizeVector(value: Vector2): Vector2 {
  const x = clamp(value.x), y = clamp(value.y);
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
  setMovement(source: string, value: Vector2): void {
    const v = normalizeVector(value);
    if (v.x || v.y) this.moves.set(source, v); else this.moves.delete(source);
  }
  setAction(id: ActionId, source: string, down: boolean, cancelled = false): void {
    const set = this.buttons.get(id) ?? new Set<string>();
    const wasHeld = set.size > 0;
    if (down) set.add(source); else set.delete(source);
    if (set.size) this.buttons.set(id, set); else this.buttons.delete(id);
    if (wasHeld !== (set.size > 0)) this.edges.push({ id, type: set.size ? "pressed" : cancelled ? "cancelled" : "released" });
  }
  addCamera(delta: { rotate?: Vector2; pan?: Vector2; zoom?: number }): void {
    if (!this.enabled) return;
    if (delta.rotate) { this.rotation.x += delta.rotate.x; this.rotation.y += delta.rotate.y; }
    if (delta.pan) { this.pan.x += delta.pan.x; this.pan.y += delta.pan.y; }
    this.zoom += delta.zoom ?? 0;
  }
  setCameraRate(rotate: Vector2, pan: Vector2): void {
    if (this.enabled) { this.rate = { ...rotate }; this.panRate = { ...pan }; }
  }
  setCameraEnabled(enabled: boolean): void {
    if (enabled !== this.enabled) { this.enabled = enabled; this.clearCamera(); }
  }
  get cameraEnabled(): boolean { return this.enabled; }
  clearCamera(): void {
    this.rotation = zero(); this.pan = zero(); this.rate = zero(); this.panRate = zero(); this.zoom = 0;
  }
  /** Cancel all active sources without producing normal release edges. */
  cancel(): void {
    this.moves.clear();
    // Preserve cancellation and other pending edges until the next readFrame.
    // A second cancel must not erase an unconsumed cancellation.
    for (const id of this.buttons.keys()) this.edges.push({ id, type: "cancelled" });
    this.buttons.clear(); this.clearCamera();
  }
  /** Consume transient edges and deltas once per game update. */
  readFrame(): InputFrame {
    const movement = normalizeVector([...this.moves.values()].reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }), zero()));
    const edges = this.edges;
    const actions = Object.fromEntries(ACTION_IDS.map(id => [id, {
      held: this.buttons.has(id),
      pressed: edges.some(edge => edge.id === id && edge.type === "pressed"),
      released: edges.some(edge => edge.id === id && edge.type === "released")
    }])) as Record<ActionId, ActionState>;
    const camera = { enabled: this.enabled, rotateDelta: this.rotation, rotateRate: { ...this.rate }, panDelta: this.pan, panRate: { ...this.panRate }, zoomDelta: this.zoom };
    this.edges = []; this.rotation = zero(); this.pan = zero(); this.zoom = 0;
    return { movement, actions, edges, camera };
  }
}
