import { actionBindings } from "./action-bindings.js";
import { ACTION_IDS, type InputConfig } from "./protocol.js";
import type { Messages } from "./i18n.js";

/** Non-interactive desktop guide for the game’s declared controls. */
export class Controller {
  /** Persistent controls section below the game. */
  readonly root = document.createElement("section");
  private readonly heading = document.createElement("h3");
  private readonly movement = document.createElement("span");
  private readonly labels: HTMLElement[] = [];

  /** Build the controller illustration and its accessible keyboard legend. */
  constructor(input: InputConfig) {
    this.root.className = "controller";
    this.root.hidden = !input.movement && !input.actions?.length;
    const pad = document.createElement("div");
    pad.className = "pad";
    pad.setAttribute("aria-hidden", "true");
    pad.dir = "ltr";
    const legend = document.createElement("div");
    legend.className = "legend";
    const actions = document.createElement("div");
    actions.className = "pad-actions";
    this.root.append(this.heading, pad, legend);
    if (input.movement) {
      const move = document.createElement("div");
      move.className = input.movement;
      if (input.movement === "joystick") move.append(document.createElement("span"));
      pad.append(move);
      const row = document.createElement("div");
      const keys = document.createElement("kbd");
      keys.textContent = "WASD / ↑ ← ↓ →";
      row.append(this.movement, keys);
      legend.append(row);
    }
    pad.append(actions);
    ACTION_IDS.forEach((id, i) => {
      const button = document.createElement("b");
      const symbol = actionBindings[i]!.symbol;
      button.textContent = symbol;
      button.dataset.action = id;
      actions.append(button);
      if (!input.actions?.[i]) {
        button.dataset.disabled = "";
        return;
      }
      const row = document.createElement("div");
      const badge = document.createElement("b");
      badge.textContent = symbol;
      badge.dataset.action = id;
      const label = document.createElement("span");
      this.labels.push(label);
      const key = document.createElement("kbd");
      key.textContent = actionBindings[i]!.key;
      row.append(badge, label, key);
      legend.append(row);
    });
  }

  /** Refresh labels when the player locale changes. */
  update(input: InputConfig, m: Messages) {
    this.heading.textContent = m.controls;
    this.movement.textContent = m.movement;
    input.actions?.forEach((name, i) => {
      this.labels[i]!.textContent = name;
    });
  }
}
