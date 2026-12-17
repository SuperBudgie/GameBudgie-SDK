import { ACTION_IDS, validateInput, type InputConfig, type Vector2 } from "../protocol.js";
import { messagesFor } from "../i18n.js";
import { InputState, type InputFrame } from "./state.js";
export * from "./state.js";
export type { InputConfig } from "../protocol.js";
export interface InputOptions {
  /** Container with the game scene and overlay. It should be positioned. */
  root: HTMLElement;
  /** Scene only; controls are siblings and never become camera targets. */
  scene: HTMLElement;
  config: InputConfig;
  locale?: string;
  controls?: "auto" | "always" | "never";
}
const CSS = `
:host{position:absolute;inset:0;pointer-events:none;z-index:10;display:block;direction:ltr}
.controls{position:absolute;inset:0;pointer-events:none;display:none}
.controls.always{display:block}
@media(any-pointer:coarse){.controls.auto{display:block}}
.stick,.action{pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;box-sizing:border-box;border:1px solid #ffffff70;color:white;background:#172434c9;outline-offset:3px}
.stick{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom));width:clamp(76px,23vmin,128px);aspect-ratio:1;border-radius:50%;display:grid;place-items:center}
.move{left:calc(12px + env(safe-area-inset-left))}
.cam{right:calc(12px + env(safe-area-inset-right));width:clamp(64px,17vmin,96px)}
.knob{width:44%;aspect-ratio:1;border-radius:50%;background:#d8e5efaa;pointer-events:none;display:grid;place-items:center;color:#182638;font:600 16px system-ui}
.actions{position:absolute;right:calc(12px + env(safe-area-inset-right));bottom:calc(16px + env(safe-area-inset-bottom));display:grid;grid-template-columns:repeat(2,minmax(48px,auto));gap:8px;align-items:end;justify-items:end;pointer-events:none}
.action{border-radius:50%;min-width:48px;min-height:48px;width:clamp(48px,13vmin,68px);aspect-ratio:1;font:600 clamp(10px,2.8vmin,13px) system-ui;padding:3px;overflow-wrap:anywhere;line-height:1.1}
.action:first-child{grid-column:2;grid-row:2;width:clamp(60px,17vmin,86px);background:#1766b6dd}
.action:nth-child(2){grid-column:2;grid-row:1}
.action:nth-child(3){grid-column:1;grid-row:2}
.action:nth-child(4){grid-column:1;grid-row:1}
.action:active,.action[data-held]{background:#3187e5}
.with-camera .cam{bottom:calc(16px + env(safe-area-inset-bottom))}
.with-camera .actions{bottom:calc(clamp(64px,17vmin,96px) + 28px + env(safe-area-inset-bottom))}
.stick[aria-disabled=true]{opacity:.45}
`;
const movementKeys: Record<string, Vector2> = {
  KeyW:{x:0,y:-1}, ArrowUp:{x:0,y:-1}, KeyS:{x:0,y:1}, ArrowDown:{x:0,y:1},
  KeyA:{x:-1,y:0}, ArrowLeft:{x:-1,y:0}, KeyD:{x:1,y:0}, ArrowRight:{x:1,y:0}
};
const actionKeys = ["Space","ShiftLeft","KeyJ","KeyE"];
const isEditable = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest("input,textarea,select,button,[contenteditable]:not([contenteditable=false])");
interface Point { x: number; y: number; startX: number; startY: number; dragged: boolean }
/** Attach engine-independent input to a game scene. */
export class GameInput extends EventTarget {
  private readonly state = new InputState();
  private readonly abort = new AbortController();
  private readonly host = document.createElement("div");
  private readonly overlay: HTMLDivElement;
  private readonly config: InputConfig;
  private readonly keys = new Set<string>();
  /** Physical keys requiring an observed keyup after focus loss or pause. */
  private readonly blockedKeys = new Set<string>();
  private readonly pointers = new Map<number, Point>();
  private readonly ignored = new Set<number>();
  private readonly cleanControls: (() => void)[] = [];
  private cameraStick?: HTMLDivElement;
  private resetCameraStick?: () => void;
  private actionsPanel?: HTMLDivElement;
  private suspended = false;
  private multi = false;
  private oldTouchAction: string;
  private oldTabIndex: string | null;
  private locale: string;
  readonly camera = {
    setEnabled: (enabled: boolean) => this.setCameraEnabled(enabled),
    getEnabled: () => this.state.cameraEnabled
  };
  constructor(private readonly options: InputOptions) {
    super();
    validateInput(options.config);
    if (!options.root.contains(options.scene) || options.root === options.scene) throw new Error("scene must be a child of root");
    this.config = structuredClone(options.config);
    this.locale = options.locale ?? "en";
    this.oldTouchAction = options.scene.style.touchAction;
    this.oldTabIndex = options.root.getAttribute("tabindex");
    if (this.oldTabIndex === null) options.root.tabIndex = 0;
    const shadow = this.host.attachShadow({mode:"open"});
    const style = document.createElement("style"); style.textContent = CSS;
    this.overlay = document.createElement("div");
    this.overlay.className = "controls " + (options.controls ?? "auto");
    shadow.append(style, this.overlay);
    options.root.append(this.host);
    if (this.config.movement) this.makeStick(false);
    if (this.config.camera) {
      this.makeStick(true);
      this.setCameraJoystickVisible(this.config.camera.showJoystick ?? false);
      options.scene.style.touchAction = "none";
      this.bindCamera();
    } else this.state.setCameraEnabled(false);
    if (this.config.actions?.length) this.makeActions();
    const signal = this.abort.signal;
    options.root.addEventListener("pointerdown", event => {
      if (!isEditable(event.target)) options.root.focus({preventScroll:true});
    }, {signal});
    options.root.addEventListener("keydown", event => this.key(event, true), {signal});
    window.addEventListener("keyup", event => {
      // Release button-origin keyboard actions regardless of the current focus.
      // The main root handler cannot observe events originating in Shadow DOM.
      if (event.code === "Space" || event.code === "Enter") {
        for (let index = 0; index < (this.config.actions?.length ?? 0); index++) {
          this.state.setAction(ACTION_IDS[index]!, "button-key:" + ACTION_IDS[index], false);
        }
      }
      this.key(event, false);
    }, {signal});
    // Keydowns may occur outside the game root while the host is paused.
    // Remember them without stealing input from the host controls.
    window.addEventListener("keydown", event => {
      if (!this.suspended || isEditable(event.target)) return;
      if ((this.config.movement && Object.hasOwn(movementKeys, event.code)) ||
          actionKeys.includes(event.code === "ShiftRight" ? "ShiftLeft" : event.code)) {
        this.blockedKeys.add(event.code);
      }
    }, {signal});
    options.root.addEventListener("focusout", event => {
      if (!(event.relatedTarget instanceof Node) || !options.root.contains(event.relatedTarget)) this.cancel();
    }, {signal});
    window.addEventListener("blur", () => this.cancel(), {signal});
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.cancel(); }, {signal});
  }
  readFrame(): InputFrame { return this.state.readFrame(); }
  /** Pause cancels all held input. Resuming requires a fresh press. */
  setSuspended(value: boolean): void {
    if (value !== this.suspended) { this.suspended = value; this.cancel(); }
  }
  setLocale(locale: string, labels?: readonly string[]): void {
    this.locale = locale;
    const m = messagesFor(locale);
    this.overlay.querySelector(".move")?.setAttribute("aria-label", m.movement);
    this.cameraStick?.setAttribute("aria-label", m.camera);
    if (labels && labels.length === this.config.actions?.length) {
      this.actionsPanel?.querySelectorAll("button").forEach((button, i) => { button.textContent = labels[i] ?? ""; });
    }
  }
  setCameraJoystickVisible(visible: boolean): void {
    if (!this.cameraStick) return;
    if (!visible) this.resetCameraStick?.();
    this.cameraStick.hidden = !visible;
    this.cameraStick.style.display = visible ? "" : "none";
    this.overlay.classList.toggle("with-camera", visible);
  }
  private key(event: KeyboardEvent, down: boolean): void {
    const movement = this.config.movement && Object.hasOwn(movementKeys,event.code) && movementKeys[event.code];
    const index = actionKeys.indexOf(event.code === "ShiftRight" ? "ShiftLeft" : event.code);
    const id = index >= 0 && index < (this.config.actions?.length ?? 0) ? ACTION_IDS[index] : undefined;
    if (!movement && !id) return;

    // A held physical key is not a new press after pause, resume or blur.
    // Only its real keyup clears the suppression, including repeat events.
    if (!down && this.blockedKeys.delete(event.code)) {
      this.keys.delete(event.code);
      // A keyup can arrive after focus moves to a virtual action button.
      // The physical source must be released even when the key was blocked.
      if (id) this.state.setAction(id, "key:" + event.code, false);
      if (movement) {
        const v = [...this.keys].reduce((sum, code) => ({ x: sum.x + (movementKeys[code]?.x ?? 0), y: sum.y + (movementKeys[code]?.y ?? 0) }), {x:0,y:0});
        this.state.setMovement("keyboard", this.config.movement === "dpad" ? {x:Math.sign(v.x),y:Math.sign(v.y)} : v);
      }
      event.preventDefault();
      return;
    }
    if (down && this.suspended) {
      this.blockedKeys.add(event.code);
      event.preventDefault();
      return;
    }
    if (down && this.blockedKeys.has(event.code)) {
      if (event.repeat) {
        // A repeat is still part of the press that was cancelled.
        event.preventDefault();
        return;
      }
      // A non-repeating keydown is a fresh press, even when its previous
      // keyup was delivered only to the parent page (outside this iframe).
      this.blockedKeys.delete(event.code);
    }
    if (down && (isEditable(event.target) || event.altKey || event.ctrlKey || event.metaKey)) return;

    if (down || this.keys.has(event.code)) event.preventDefault();
    if (down) this.keys.add(event.code); else this.keys.delete(event.code);
    if (movement) {
      const v = [...this.keys].reduce((sum, code) => ({ x: sum.x + (movementKeys[code]?.x ?? 0), y: sum.y + (movementKeys[code]?.y ?? 0) }), {x:0,y:0});
      this.state.setMovement("keyboard", this.config.movement === "dpad" ? {x:Math.sign(v.x),y:Math.sign(v.y)} : v);
    }
    if (id) this.state.setAction(id, "key:" + event.code, down);
  }
  private makeStick(camera: boolean): void {
    const el = document.createElement("div");
    el.className = "stick " + (camera ? "cam" : "move");
    el.setAttribute("role","group");
    el.setAttribute("aria-label", camera ? messagesFor(this.locale).camera : messagesFor(this.locale).movement);
    const knob = document.createElement("div"); knob.className = "knob";
    if (!camera && this.config.movement === "dpad") knob.textContent = "✥";
    if (camera) knob.textContent = "◎";
    el.append(knob); this.overlay.append(el);
    if (camera) this.cameraStick = el;
    let active: number | undefined;
    const reset = () => {
      const previous = active; active = undefined;
      if (previous !== undefined && el.hasPointerCapture(previous)) el.releasePointerCapture(previous);
      knob.style.transform = "";
      if (camera) this.state.setCameraRate({x:0,y:0},{x:0,y:0});
      else this.state.setMovement("touch", {x:0,y:0});
    };
    this.cleanControls.push(reset);
    if (camera) this.resetCameraStick = reset;
    const update = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const radius = Math.max(1, rect.width * .32);
      let x = (e.clientX - rect.left - rect.width/2) / radius;
      let y = (e.clientY - rect.top - rect.height/2) / radius;
      const length = Math.hypot(x,y);
      if (length < .12) { x=0; y=0; }
      else if (length > 1) { x/=length; y/=length; }
      if (!camera && this.config.movement === "dpad") {
        if (Math.abs(x) >= Math.abs(y)) { x=Math.sign(x); y=0; } else { y=Math.sign(y); x=0; }
      }
      knob.style.transform = "translate(" + x*radius + "px," + y*radius + "px)";
      if (!camera) this.state.setMovement("touch",{x,y});
      else if (this.config.camera?.type === "pan-zoom") this.state.setCameraRate({x:0,y:0},{x,y});
      else this.state.setCameraRate({x:x*2.5,y:y*2.5},{x:0,y:0});
    };
    const signal = this.abort.signal;
    el.addEventListener("pointerdown", e => {
      if (this.suspended || active !== undefined || e.button !== 0 || (camera && !this.state.cameraEnabled)) return;
      e.preventDefault(); active=e.pointerId; el.setPointerCapture(e.pointerId); update(e);
    }, {signal});
    el.addEventListener("pointermove", e => { if (e.pointerId === active) update(e); }, {signal});
    for (const type of ["pointerup","pointercancel","lostpointercapture"] as const) el.addEventListener(type, e => { if (e.pointerId === active) reset(); }, {signal});
  }
  private makeActions(): void {
    const panel = document.createElement("div"); panel.className="actions"; this.actionsPanel=panel;
    this.config.actions?.forEach((label,index) => {
      const id = ACTION_IDS[index]!;
      const button = document.createElement("button"); button.type="button"; button.className="action"; button.textContent=label;
      button.dataset.action=id; panel.append(button);
      const active = new Set<number>();
      const release = (pointer: number, cancelled: boolean) => {
        if (!active.delete(pointer)) return;
        this.state.setAction(id,"pointer:"+pointer,false,cancelled);
        if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
        if (!active.size) delete button.dataset.held;
      };
      this.cleanControls.push(() => { for (const pointer of [...active]) release(pointer,true); });
      const signal = this.abort.signal;
      button.addEventListener("pointerdown", e => {
        if (this.suspended || e.button !== 0) return;
        e.preventDefault(); active.add(e.pointerId); button.setPointerCapture(e.pointerId);
        button.dataset.held=""; this.state.setAction(id,"pointer:"+e.pointerId,true);
      }, {signal});
      for (const type of ["pointerup","pointercancel","lostpointercapture"] as const) button.addEventListener(type,e=>release(e.pointerId,type!=="pointerup"),{signal});
      button.addEventListener("keydown", e => {
        if (e.code!=="Space" && e.code!=="Enter") return;
        e.preventDefault(); e.stopPropagation();
        if (this.suspended) { this.blockedKeys.add(e.code); return; }
        if (this.blockedKeys.has(e.code)) {
          if (e.repeat) return;
          // A new keyboard press on a focused action button must also
          // recover if the release happened outside the game iframe.
          this.blockedKeys.delete(e.code);
        }
        this.keys.add(e.code);
        this.state.setAction(id,"button-key:"+id,true);
      },{signal});
      button.addEventListener("keyup", e => {
        if (e.code!=="Space" && e.code!=="Enter") return;
        e.preventDefault(); e.stopPropagation();
        // Keyboard releases are window-scoped because focus may have moved
        // between the game root and a button while the key was held.
        this.keys.delete(e.code);
        this.blockedKeys.delete(e.code);
        this.state.setAction(id,"button-key:"+id,false);
      },{signal});
      button.addEventListener("blur",()=>this.state.setAction(id,"button-key:"+id,false,true),{signal});
    });
    this.overlay.append(panel);
  }
  private bindCamera(): void {
    const scene = this.options.scene, signal=this.abort.signal;
    const distance = () => {
      const [a,b] = [...this.pointers.values()];
      return a && b ? Math.hypot(a.x-b.x,a.y-b.y) : 0;
    };
    scene.addEventListener("pointerdown",e=>{
      if (this.suspended || !this.state.cameraEnabled || this.ignored.has(e.pointerId) || e.button!==0 || isEditable(e.target)) return;
      this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,dragged:false});
      if (this.pointers.size>1) this.multi=true;
      scene.setPointerCapture(e.pointerId);
    },{signal});
    scene.addEventListener("pointermove",e=>{
      const p=this.pointers.get(e.pointerId);
      if (!p || !this.state.cameraEnabled || this.suspended) return;
      const before=distance(), dx=e.clientX-p.x, dy=e.clientY-p.y;
      p.x=e.clientX;p.y=e.clientY;
      if (this.pointers.size===2) {
        const after=distance();
        if (before>0 && after>0 && this.config.camera?.type!=="free-look") this.state.addCamera({zoom:Math.log(after/before)});
        return;
      }
      if (this.multi) return;
      if (!p.dragged && Math.hypot(p.x-p.startX,p.y-p.startY)<6) return;
      const delta = p.dragged ? {x:dx,y:dy} : {x:p.x-p.startX,y:p.y-p.startY};
      p.dragged=true;
      if (this.config.camera?.type==="pan-zoom") this.state.addCamera({pan:{x:delta.x/Math.max(1,scene.clientWidth),y:delta.y/Math.max(1,scene.clientHeight)}});
      else this.state.addCamera({rotate:{x:delta.x*.005,y:delta.y*.005}});
    },{signal});
    const end = (e: PointerEvent, cancelled: boolean) => {
      this.ignored.delete(e.pointerId);
      const p=this.pointers.get(e.pointerId);
      if (!p) return;
      const tap=!cancelled && !p.dragged && !this.multi && Math.hypot(e.clientX-p.startX,e.clientY-p.startY)<6 && this.state.cameraEnabled;
      this.pointers.delete(e.pointerId);
      if (!this.pointers.size) this.multi=false;
      if (tap) {
        const rect=scene.getBoundingClientRect();
        this.dispatchEvent(new CustomEvent("tap",{detail:{x:e.clientX-rect.left,y:e.clientY-rect.top,pointerType:e.pointerType}}));
      }
    };
    scene.addEventListener("pointerup",e=>end(e,false),{signal});
    scene.addEventListener("pointercancel",e=>end(e,true),{signal});
    scene.addEventListener("lostpointercapture",e=>end(e,true),{signal});
    scene.addEventListener("wheel",e=>{
      if (this.suspended || !this.state.cameraEnabled || this.config.camera?.type==="free-look" || isEditable(e.target)) return;
      e.preventDefault();
      const scale=e.deltaMode===1?16:e.deltaMode===2?scene.clientHeight:1;
      this.state.addCamera({zoom:-e.deltaY*scale*.002});
    },{signal,passive:false});
  }
  private setCameraEnabled(enabled: boolean): void {
    if (!this.config.camera || enabled===this.state.cameraEnabled) return;
    this.state.setCameraEnabled(enabled);
    this.cameraStick?.setAttribute("aria-disabled",String(!enabled));
    if (!enabled) {
      for (const id of this.pointers.keys()) this.ignored.add(id);
      this.pointers.clear(); this.multi=false;
      // Do not transfer ownership of an already captured gesture.
      this.resetCameraStick?.();
    }
  }
  cancel(): void {
    for (const code of this.keys) this.blockedKeys.add(code);
    this.keys.clear();
    this.state.cancel();
    for (const id of this.pointers.keys()) this.ignored.add(id);
    this.pointers.clear(); this.multi=false;
    this.cleanControls.forEach(clean=>clean());
  }
  dispose(): void {
    this.cancel(); this.abort.abort();
    for (const id of this.ignored) if (this.options.scene.hasPointerCapture(id)) this.options.scene.releasePointerCapture(id);
    this.ignored.clear(); this.blockedKeys.clear(); this.host.remove();
    this.options.scene.style.touchAction=this.oldTouchAction;
    if (this.oldTabIndex===null) this.options.root.removeAttribute("tabindex"); else this.options.root.setAttribute("tabindex",this.oldTabIndex);
  }
}
export function createGameInput(options: InputOptions): GameInput { return new GameInput(options); }
