import type { AudioState } from "./protocol.js";
import type { Messages } from "./i18n.js";

interface PreviewOptions {
  fallback: HTMLElement;
  cover: string | undefined;
  clip: string | undefined;
  onFullscreen: () => void;
  onPlay: (event: MouseEvent) => void;
  audio: AudioState;
  setAudio: (value: AudioState) => void;
}

function timestamp(seconds: number): string {
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

/** Optional media intro layered over a preloaded, paused game. */
export class GamePreview {
  /** Mounted inside the player stage until the first play request. */
  readonly root = document.createElement("section");
  private readonly timeline = document.createElement("input");
  private readonly sound = document.createElement("button");
  private readonly volume = document.createElement("input");
  private readonly time = document.createElement("span");
  private readonly play = document.createElement("button");
  private readonly expand = document.createElement("button");
  private readonly transportToggle = document.createElement("button");
  private readonly toggle = document.createElement("button");
  private messages?: Messages;
  private readonly video?: HTMLVideoElement;

  /**
   * Keep the cover visible until the first video frame plays.
   * @param options - Preview media, shared audio settings and game launch callback.
   */
  constructor(options: PreviewOptions) {
    const { fallback, cover, clip, onPlay } = options;
    this.root.className = "preview";
    const media = document.createElement("div");
    media.className = "preview-media";
    fallback.setAttribute("aria-hidden", "true");
    media.append(fallback);
    if (cover) {
      const image = document.createElement("img");
      image.alt = "";
      image.onerror = () => image.remove();
      image.src = cover;
      media.append(image);
    }
    if (clip && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.video = document.createElement("video");
      this.setAudio(options.audio);
      this.expand.onclick = options.onFullscreen;
      this.mountClip(media, this.video, clip, options.setAudio);
    }
    this.play.type = "button";
    this.play.onclick = onPlay;
    media.append(this.play);
    this.root.append(media);
  }

  private createTransport(video: HTMLVideoElement, setAudio: PreviewOptions["setAudio"]): HTMLElement {
    const strip = document.createElement("div");
    strip.className = "transport";
    this.sound.type = "button";
    this.sound.onclick = () => setAudio({ volume: video.volume, muted: !video.muted });
    this.volume.type = "range";
    this.volume.step = "0.01";
    this.volume.max = "1";
    this.volume.oninput = () => setAudio({ volume: this.volume.valueAsNumber, muted: video.muted });
    this.timeline.type = "range";
    this.timeline.className = "seek";
    this.timeline.step = "any";
    this.timeline.oninput = () => {
      video.currentTime = this.timeline.valueAsNumber;
    };
    video.ontimeupdate = video.ondurationchange = () => {
      if (!Number.isFinite(video.duration)) return;
      this.timeline.max = String(video.duration);
      this.timeline.value = String(video.currentTime);
      this.time.textContent = timestamp(video.currentTime) + " / " + timestamp(video.duration);
    };
    this.transportToggle.type = "button";
    this.transportToggle.className = "video-toggle";
    this.transportToggle.onclick = () => this.toggle.click();
    this.expand.type = "button";
    this.expand.className = "expand";
    this.expand.disabled = !document.fullscreenEnabled;
    strip.append(this.transportToggle, this.time, this.timeline, this.sound, this.volume, this.expand);
    strip.hidden = true;
    return strip;
  }

  private mountClip(
    media: HTMLElement,
    video: HTMLVideoElement,
    clip: string,
    setAudio: PreviewOptions["setAudio"],
  ): void {
    const strip = this.createTransport(video, setAudio);
    video.loop = true;
    video.playsInline = true;
    this.toggle.type = "button";
    this.toggle.className = "clip-toggle";
    this.toggle.hidden = true;
    const showCover = () => {
      video.classList.remove("playing");
      this.toggle.hidden = true;
      strip.hidden = true;
    };
    this.toggle.onclick = () => {
      if (video.paused) void video.play().catch(showCover);
      else video.pause();
    };
    video.onplaying = () => {
      video.classList.add("playing");
      this.toggle.hidden = false;
      strip.hidden = false;
      this.updateToggle();
    };
    video.onpause = () => this.updateToggle();
    video.onerror = showCover;
    video.src = clip;
    media.append(video, this.toggle, strip);
    void this.autoplay(video);
  }

  private async autoplay(video: HTMLVideoElement): Promise<void> {
    try {
      await video.play();
    } catch {
      // Disposal removes src and interrupts play(). Never restart a discarded clip.
      if (!video.hasAttribute("src") || video.error) return;
      // A muted retry must leave the player's saved game volume and mute state intact.
      video.muted = true;
      this.updateSound();
      try {
        await video.play();
      } catch {
        if (video.hasAttribute("src") && !video.error) this.toggle.hidden = false;
      }
    }
  }

  /** Update localized copy without resetting the video. */
  update(messages: Messages) {
    this.timeline.setAttribute("aria-label", messages.seek);
    this.volume.setAttribute("aria-label", messages.volume);
    this.play.textContent = messages.playGame;
    this.messages = messages;
    this.updateSound();
    this.updateToggle();
  }

  /** Mirror explicit changes from either volume control. */
  setAudio(audio: AudioState) {
    if (!this.video) return;
    this.video.volume = audio.volume;
    this.video.muted = audio.muted;
    this.updateSound();
  }

  private updateSound() {
    if (!this.video || !this.messages) return;
    this.volume.disabled = this.video.muted;
    this.volume.value = String(this.video.volume);
    this.sound.className = this.video.muted ? "muted" : "sound";
    this.sound.setAttribute("aria-label", this.video.muted ? this.messages.unmute : this.messages.mute);
  }

  private updateToggle() {
    if (!this.video || !this.messages) return;
    const paused = this.video.paused;
    this.expand.hidden = !!document.fullscreenElement;
    this.expand.setAttribute("aria-label", this.messages.fullscreen);
    for (const button of [this.toggle, this.transportToggle]) {
      button.classList.toggle("paused", paused);
      button.setAttribute("aria-label", paused ? this.messages.resumePreview : this.messages.pausePreview);
    }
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
