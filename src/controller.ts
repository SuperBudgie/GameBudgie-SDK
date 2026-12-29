import { ACTION_BINDINGS, ACTION_IDS, type ActionId, type InputConfig } from "./protocol.js";
import type { Messages } from "./i18n.js";

function actionBadge(id: ActionId): HTMLElement {
  const badge = document.createElement("b");
  badge.dataset.action = id;
  badge.textContent = ACTION_BINDINGS[id].symbol;
  return badge;
}

/** Non-interactive desktop guide for the game’s declared controls. */
export class Controller {
  /** Persistent controls section below the game. */
  readonly root = document.createElement("section");
  private readonly heading = document.createElement("h3");
  private readonly movement = document.createElement("span");
  private readonly labels: HTMLElement[] = [];

  /**
   * Build the controller illustration and its accessible keyboard legend.
   * @param input - Validated movement mode and contiguous action slots.
   */
  constructor(input: InputConfig) {
    this.root.className = "controller";
    this.root.hidden = !input.movement && !input.actions?.length;
    const pad = document.createElement("div");
    pad.className = "pad";
    pad.setAttribute("aria-hidden", "true");
    // Keep physical button positions fixed even when the legend reads right to left.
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
    // Keep all four slots on the pad, but advertise only shortcuts the game accepts.
    ACTION_IDS.forEach((id, index) => {
      const face = actionBadge(id);
      actions.append(face);
      if (!input.actions?.[index]) {
        face.dataset.disabled = "";
        return;
      }

      const row = document.createElement("div");
      const label = document.createElement("span");
      this.labels.push(label);
      const key = document.createElement("kbd");
      key.textContent = ACTION_BINDINGS[id].key;
      row.append(actionBadge(id), label, key);
      legend.append(row);
    });
  }

  /**
   * Refresh labels without rebuilding the pad.
   * @param input - Localized manifest controls in their original slot order.
   * @param messages - Player translations for the current locale.
   */
  update(input: InputConfig, messages: Messages): void {
    this.heading.textContent = messages.controls;
    this.movement.textContent = messages.movement;
    this.labels.forEach((label, index) => {
      label.textContent = input.actions?.[index] ?? "";
    });
  }
}
