import type { Messages } from "./i18n.js";

/** Optional media intro layered over a preloaded, paused game. */
export class GamePreview {
  /** Mounted inside the player stage until the first play request. */
  readonly root = document.createElement("section");
  private readonly title = document.createElement("h2");
  private readonly description = document.createElement("p");
  private readonly play = document.createElement("button");
  private readonly toggle = document.createElement("button");
  private messages?: Messages;
  private readonly video?: HTMLVideoElement;

  /** Keep the cover visible until a frame is actually playing. */
  constructor(cover: string | undefined, clip: string | undefined, onPlay: () => void) {
    this.root.className = "preview";
    const media = document.createElement("div");
    media.className = "preview-media";
    if (cover) {
      const image = document.createElement("img");
      image.alt = "";
      image.onerror = () => image.remove();
      image.src = cover;
      media.append(image);
    }
    if (clip && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const video = (this.video = document.createElement("video"));
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      this.toggle.type = "button";
      this.toggle.className = "clip-toggle";
      this.toggle.hidden = true;
      const fallback = () => {
        video.classList.remove("playing");
        this.toggle.hidden = true;
      };
      this.toggle.onclick = () => {
        if (video.paused) void video.play().catch(fallback);
        else video.pause();
      };
      video.onplaying = () => {
        video.classList.add("playing");
        this.toggle.hidden = false;
        this.updateToggle();
      };
      video.onpause = () => this.updateToggle();
      video.onerror = fallback;
      video.src = clip;
      media.append(video, this.toggle);
      void video.play().catch(fallback);
    }
    this.play.type = "button";
    this.play.onclick = onPlay;
    media.append(this.play);
    this.root.append(media, this.title, this.description);
  }

  /** Update localized copy without resetting the video. */
  update(title: string, description: string, messages: Messages) {
    this.title.textContent = title;
    this.description.textContent = description;
    this.play.textContent = messages.playGame;
    this.messages = messages;
    this.updateToggle();
  }

  private updateToggle() {
    if (!this.video || !this.messages) return;
    const paused = this.video.paused;
    this.toggle.classList.toggle("paused", paused);
    this.toggle.setAttribute("aria-label", paused ? this.messages.resumePreview : this.messages.pausePreview);
  }

  /** Stop downloading media when starting or leaving the game. */
  dispose() {
    this.play.onclick = null;
    this.root.remove();
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute("src");
      this.video.load();
    }
  }
}
