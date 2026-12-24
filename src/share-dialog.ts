import type { Messages } from "./i18n.js";
import type { SharePlan, ShareStatus } from "./share.js";

/** Present the host-controlled confirmation. Its cancellation handle expires on acceptance. */
function confirmShare(
  root: HTMLElement,
  labels: Messages,
  plan: SharePlan,
  omitted: boolean,
  decide: (accepted: boolean, block: boolean) => void,
): () => void {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "share-heading");
  const heading = document.createElement("h2");
  heading.id = "share-heading";
  heading.textContent = labels.shareHeading;
  const previewBody = document.createElement("div");
  previewBody.className = "share-preview";
  previewBody.tabIndex = 0;
  dialog.append(heading, previewBody);

  const paragraph = (value: string) => {
    const p = document.createElement("p");
    p.textContent = value;
    previewBody.append(p);
    return p;
  };
  const { data, method } = plan;
  const attachment = data.files?.[0];
  let preview: string | undefined;
  if (attachment?.type.startsWith("image/")) {
    preview = URL.createObjectURL(attachment);
    const image = document.createElement("img");
    image.alt = "";
    image.src = preview;
    previewBody.append(image);
  } else if (attachment) paragraph(attachment.name);
  if (data.text) paragraph(data.text).dir = "auto";
  if (data.url) paragraph(data.url).dir = "ltr";
  if (omitted) paragraph(labels.imageOmitted);

  const label = document.createElement("label");
  const block = document.createElement("input");
  block.type = "checkbox";
  label.append(block, " ", labels.blockSharing);
  const actions = document.createElement("footer");
  const cancel = document.createElement("button");
  cancel.autofocus = true;
  cancel.textContent = labels.cancel;
  const accept = document.createElement("button");
  accept.textContent = method === "clipboard" ? labels.copyLink : labels.share;
  actions.append(cancel, accept);
  dialog.append(label, actions);
  root.append(dialog);

  let pending = true;
  const finish = (accepted: boolean) => {
    if (!pending) return;
    pending = false;
    clearTimeout(timer);
    if (preview) URL.revokeObjectURL(preview);
    dialog.close();
    dialog.remove();
    decide(accepted, block.checked);
  };
  const dismiss = () => finish(false);
  const timer = setTimeout(dismiss, 55000);
  cancel.onclick = dismiss;
  dialog.oncancel = dismiss;
  dialog.onkeydown = (event) => {
    event.stopPropagation();
    if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  };
  accept.onclick = () => finish(true);
  dialog.showModal();
  return dismiss;
}

/** Limit game requests independently of direct toolbar gestures. */
export class ShareRequests {
  private dismiss?: () => void;
  private busy = false;
  private blocked = false;
  private nextAllowed = 0;

  /** Cancel only a pending prompt. A confirmed browser operation owns its result. */
  cancel() {
    this.dismiss?.();
  }

  /** Admit at most one game request and reply on its own channel. */
  request(
    port: MessagePort,
    root: HTMLElement,
    labels: Messages,
    plan: SharePlan | undefined,
    omitted: boolean,
    run: (plan: SharePlan) => Promise<ShareStatus>,
  ) {
    const reply = (status: ShareStatus) => {
      port.postMessage(status);
      port.close();
    };
    if (!plan || this.blocked || this.busy || performance.now() < this.nextAllowed) {
      reply("unavailable");
      return;
    }
    this.busy = true;
    const settle = (status: ShareStatus) => {
      this.busy = false;
      this.nextAllowed = performance.now() + (status === "cancelled" ? 30000 : 3000);
      reply(status);
    };
    port.postMessage("confirming");
    this.dismiss = confirmShare(root, labels, plan, omitted, (accepted, block) => {
      this.dismiss = undefined;
      this.blocked = block;
      if (!accepted) return settle("cancelled");
      port.postMessage("sharing");
      void run(plan).then(settle, () => settle("failed"));
    });
  }
}
