import { ACTION_IDS, type InputConfig, type PadInput } from "./protocol.js";
import { direction } from "./input/direction.js";
import type { Messages } from "./i18n.js";

/** Desktop input surface. Pointer capture keeps release paired with the owning control. */
export class Controller {
  /** Persistent controls section below the game. */
  readonly root = document.createElement("section");
  private readonly heading = document.createElement("h3");
  private readonly move = document.createElement("div");
  private readonly labels: HTMLElement[] = [];
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly releases = new Set<() => void>();

  /** Bind controls once so locale and audio changes preserve pointer ownership. */
  constructor(input: InputConfig, send: (value: PadInput) => void, signal: AbortSignal) {
    this.root.className = "controller";
    this.root.hidden = !input.movement && !input.actions?.length;
    const pad = document.createElement("div");
    pad.className = "pad";
    pad.dir = "ltr";
    const legend = document.createElement("div");
    legend.className = "legend";
    const actions = document.createElement("div");
    actions.className = "pad-actions";
    this.root.append(this.heading, pad, legend);
    pad.append(this.move, actions);
    if (input.movement) {
      const digital = input.movement === "dpad";
      this.move.className = digital ? "dpad" : "joystick";
      this.move.setAttribute("role", "group");
      const knob = document.createElement("span");
      if (!digital) this.move.append(knob);
      this.bind(
        this.move,
        (e) => {
          const value = e ? direction(this.move, e, digital) : { x: 0, y: 0 };
          knob.style.transform = "translate(" + value.x * 66 + "%," + value.y * 66 + "%)";
          send(value);
        },
        true,
      );
    }
    input.actions?.forEach((_, i) => {
      const button = document.createElement("button");
      button.type = "button";
      const symbol = String.fromCharCode(65 + i);
      button.textContent = symbol;
      actions.append(button);
      this.buttons.push(button);
      this.bind(button, (e, cancelled) => send({ action: ACTION_IDS[i]!, down: !!e, cancelled }), false);
      const row = document.createElement("div");
      const badge = document.createElement("b");
      badge.textContent = symbol;
      const label = document.createElement("span");
      this.labels.push(label);
      const key = document.createElement("kbd");
      key.textContent = ["Space", "Shift", "J", "E"][i]!;
      row.append(badge, label, key);
      legend.append(row);
    });
    window.addEventListener("blur", () => this.reset(), { signal });
    signal.addEventListener("abort", () => this.reset(), { once: true });
  }
  private bind(
    el: HTMLElement,
    update: (e: PointerEvent | undefined, cancelled: boolean) => void,
    drag: boolean,
  ) {
    let owner: number | undefined;
    const release = (cancelled: boolean) => {
      if (owner === undefined) return;
      const id = owner;
      owner = undefined;
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
      el.classList.remove("held");
      update(undefined, cancelled);
    };
    this.releases.add(() => release(true));
    el.onpointerdown = (e) => {
      if (owner !== undefined || e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      owner = e.pointerId;
      el.classList.add("held");
      update(e, false);
    };
    el.onpointermove = (e) => {
      if (drag && e.pointerId === owner) update(e, false);
    };
    el.onpointerup = (e) => {
      if (e.pointerId === owner) release(false);
    };
    el.onlostpointercapture = el.onpointercancel = (e) => {
      if (e.pointerId === owner) release(true);
    };
    if (el instanceof HTMLButtonElement)
      el.onclick = (e) => {
        // Keyboard and assistive activation generate a click without a pointer press.
        if (!e.detail && owner === undefined) {
          update(e as PointerEvent, false);
          update(undefined, false);
        }
      };
  }
  /** Discard held controls before a session or visibility change. */
  reset() {
    for (const release of this.releases) release();
  }
  /** Update localized labels without rebuilding controls. */
  update(input: InputConfig, m: Messages, enabled: boolean) {
    this.heading.textContent = m.controls;
    this.move.setAttribute("aria-label", m.movement);
    this.root.inert = !enabled;
    if (!enabled) this.reset();
    input.actions?.forEach((name, i) => {
      this.labels[i]!.textContent = name;
      this.buttons[i]!.setAttribute("aria-label", name);
    });
  }
}
