import { wordmark } from "./brand.js";

const icons = {
  pause: "M8 5v14M16 5v14",
  resume: "M6 4l13 8-13 8z",
  restart: "M4 10a8 8 0 1 1 2 8M4 4v6h6",
  sound: "M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 5q6 7 0 14",
  muted: "M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6",
  camera: "M3 6h12v12H3zM15 10l6-4v12l-6-4",
  expand: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
  shrink: "M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5",
  share: "M3 19Q3 8 13 8V4l8 8-8 8v-5Q7 14 3 19z",
  close: "M5 5l14 14M19 5L5 19",
  more: "M5 12h.2m6.8 0h.2m6.8 0h.2",
};

function icon(name: keyof typeof icons) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="${name === "more" ? 4 : 2}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Supply the shadow stylesheet with self-contained artwork for offline playback. */
export function applyPlayerArtwork(host: HTMLElement): void {
  host.style.setProperty("--player-wordmark", `url("${wordmark}")`);
  for (const name of Object.keys(icons) as (keyof typeof icons)[]) {
    host.style.setProperty("--icon-" + name, icon(name));
  }
}
