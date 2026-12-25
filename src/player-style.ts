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
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
}

/** Shared player theme, scoped to the host shadow root. */
export const CSS = /* CSS */ `
  :host {
    --ink: #fff5e6;
    --panel: #361b12;
    --base: #190d09;
    --border: #875336;
    --accent: #ffc32a;
    display: block;
    container-type: inline-size;
    font:
      500 14px/1.4 ui-rounded,
      "Trebuchet MS",
      system-ui,
      sans-serif;
    color: var(--ink);
    background: var(--base);
  }
  * {
    box-sizing: border-box;
  }
  [hidden] {
    display: none !important;
  }
  .shell {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .bar,
  .tools,
  .brand,
  button,
  dialog footer {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .bar {
    padding: 8px 16px;
    background: linear-gradient(110deg, #492415, var(--panel) 45%, #25110b);
    border-bottom: 1px solid var(--border);
  }
  .brand {
    font-size: 19px;
    font-weight: 900;
    letter-spacing: -0.7px;
    gap: 0;
  }
  .brand b {
    color: #40c6ff;
  }
  .brand::before,
  .status::before {
    content: "";
    width: 32px;
    height: 42px;
    margin-inline-end: 6px;
    background: url("${wordmark}") left center / auto 100% no-repeat;
  }
  .title {
    border-inline-start: 1px solid var(--border);
    padding-inline-start: 14px;
    margin-inline: 6px auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-weight: 700;
  }
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  iframe,
  .status {
    position: absolute;
    inset: 0;
    border: 0;
    width: 100%;
    height: 100%;
  }
  .status {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 12px;
    background: radial-gradient(ellipse at center, #512613, var(--base));
    text-align: center;
    padding: 12px;
    font-size: 18px;
    font-weight: 800;
  }
  .status::before {
    width: 64px;
    height: 84px;
    margin: 0;
  }
  button {
    justify-content: center;
    font: inherit;
    font-weight: 700;
    color: inherit;
    border-radius: 24px;
    border: 1px solid var(--border);
    background: #ffffff0c;
    min-height: 44px;
    min-width: 44px;
    padding: 0 16px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button:not(:disabled):hover {
    background-color: #ffffff20;
  }
  button:focus-visible,
  input:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  input {
    accent-color: var(--accent);
  }
  input[type="range"] {
    width: clamp(72px, 10cqw, 132px);
  }
  .bar button {
    padding: 0;
    font-size: 0;
    gap: 0;
    border-color: transparent;
    background: transparent;
  }
  .bar .share,
  dialog button:last-child,
  .bar .resume {
    background: linear-gradient(#ffd54a, #ffb608);
    color: var(--base);
    font-size: 14px;
    gap: 6px;
    padding: 0 16px;
  }
  .bar button[aria-pressed="true"] {
    color: var(--accent);
    background: #ffffff12;
  }
  .bar button::before {
    content: "";
    width: 22px;
    height: 22px;
    background: currentColor;
  }
  ${(Object.keys(icons) as (keyof typeof icons)[]).map((name) => `.bar .${name}::before { mask:${icon(name)}; }`).join("\n")}
  .status.paused {
    background: #120805ac;
    text-shadow: 0 2px 5px #000;
    gap: 4px;
    overflow-wrap: anywhere;
    color: #ffe0a0;
    font-size: 16px;
  }
  .status.paused strong {
    font-size: 22px;
    color: var(--ink);
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .toast {
    position: absolute;
    z-index: 2;
    top: max(12%, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    pointer-events: none;
  }
  .toast:not(:empty) {
    color: var(--ink);
    background: var(--base);
    border: 1px solid var(--accent);
    border-radius: 24px;
    padding: 10px 20px;
    box-shadow: 0 4px 20px #0006;
    font-weight: 700;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  .share-preview {
    overflow: auto;
    overscroll-behavior: contain;
    min-height: 0;
    margin-bottom: 12px;
  }
  .share-preview:focus-visible {
    outline: 2px solid var(--accent);
  }
  .share-preview p:first-child {
    margin-top: 0;
  }
  dialog {
    width: min(92%, 28rem);
    max-height: 94dvh;
    overflow: hidden;
    overflow-wrap: anywhere;
    padding: clamp(10px, 3vh, 24px);
    color: inherit;
    background: linear-gradient(var(--panel), var(--base));
    border: 1px solid var(--border);
    border-radius: 22px;
    box-shadow: 0 16px 50px #0008;
  }
  dialog::backdrop {
    background: #100704aa;
  }
  dialog img {
    max-width: 100%;
    max-height: 30vh;
    border-radius: 12px;
  }
  dialog h2 {
    font-size: 1.35rem;
    margin: 0 0 10px;
  }
  dialog p {
    white-space: pre-wrap;
  }
  dialog p[dir="ltr"] {
    color: #ffd999;
  }
  dialog footer {
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 12px;
  }
  dialog label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  dialog input {
    width: 18px;
    height: 18px;
    flex: none;
  }
  @container (max-width:850px) {
    .bar {
      padding: 4px 6px;
      gap: 2px;
    }
    .tools {
      gap: 2px;
    }
    .brand {
      font-size: 0;
    }
    .bar .share,
    .bar .resume {
      font-size: 0;
      padding: 0;
      gap: 0;
    }
  }
  @container (max-width:590px) {
    .bar:not(.compact) {
      flex-wrap: wrap;
      justify-content: center;
      padding: 2px 6px;
    }
    .bar:not(.compact) .title {
      flex-basis: calc(100% - 54px);
      padding-inline-start: 8px;
    }
    .brand::before {
      width: 24px;
      height: 30px;
    }
    .bar,
    .tools {
      gap: 0;
    }
    .bar:not(.compact) {
      overflow-x: auto;
    }
    .bar:not(.compact) .tools {
      flex-wrap: wrap;
      justify-content: center;
      max-width: calc(100% - 44px);
    }
    .bar:not(.compact) input[type="range"] {
      width: clamp(40px, 100cqw - 280px, 120px);
    }
  }
  @media (max-height: 440px) {
    .status.paused::before { width: 28px; height: 36px; }
    .status.paused strong { font-size: 17px; }
  }
  @container (max-width:850px) {
    .compact {
      z-index: 1;
      position: absolute;
      top: max(8px, env(safe-area-inset-top));
      inset-inline-end: max(10px, env(safe-area-inset-right));
      padding: 0;
      border: 1px solid #fff5;
      background: #200e0ad9;
      border-radius: 25px;
    }
    .compact .brand,
    .compact .title,
    .compact .tools {
      display: none;
    }
    .compact .pause::before {
      mask: ${icon("more")};
    }
    .compact.open {
      inset: auto 0 0;
      max-height: 100%;
      flex-wrap: wrap;
      justify-content: center;
      padding: 12px 16px max(12px, env(safe-area-inset-bottom));
      overflow: auto;
      background: linear-gradient(var(--panel), var(--base));
      border-radius: 22px 22px 0 0;
      border-color: var(--border);
      gap: 8px;
    }
    /* Keep the iframe full size while the status occupies only the space above the sheet. */
    .shell.paused:has(.compact) {
      display: grid;
      grid-template-rows: minmax(0, 1fr) auto;
      grid-template-columns: minmax(0, 1fr);
    }
    .compact.open + .stage:has(.paused) {
      display: contents;
    }
    .shell.paused .compact.open {
      position: relative;
      grid-area: 2 / 1;
      max-height: 65dvh;
    }
    .compact.open + .stage .paused {
      position: relative;
      grid-area: 1 / 1;
      overflow: hidden;
    }

    .compact.open .tools {
      display: flex;
      order: 2;
      flex-basis: 100%;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px;
    }
    .compact.open button:not(.close) {
      font-size: 14px;
      gap: 6px;
      padding: 0 12px;
    }
    .compact.open input[type="range"] {
      display: block;
    }
    .compact.open .restart {
      border-color: var(--border);
      flex-basis: 100%;
      margin: 8px 0 0;
    }
    .compact.open .resume {
      flex: 1;
    }
    .compact.open .pause {
      display: none;
    }
    .compact.open .close {
      margin-inline-start: auto;
    }
    .compact .close {
      border-inline-start: 1px solid #fff4;
      border-radius: 0 25px 25px 0;
    }
  }
  .previewing .pause, .previewing .resume, .previewing .tools > :not(.share), .previewing .title {
    display: none;
  }
  .previewing .brand { margin-inline-end: auto; }
  .previewing .tools { flex: none; }
  .preview {
    position: absolute;
    inset: 0;
    overflow: auto;
    background: var(--base);
    container-type: size;
  }
  .preview-media {
    position: relative;
    height: clamp(110px, calc(100cqh - 118px), 60cqw);
    background: url("${wordmark}") center 42% / min(64%, 300px) auto no-repeat,
      radial-gradient(circle, #ffd69e24 1px, transparent 1.5px) center / 20px 20px,
      radial-gradient(ellipse at center, #99512d, #30160d);
  }
  @container (orientation: portrait) {
    .preview-media { height: clamp(110px, 68cqh, 115cqw); }
  }
  .preview-media::after {
    content: "";
    position: absolute;
    inset: auto 0 0;
    height: min(55%, 130px);
    pointer-events: none;
    background: linear-gradient(transparent, #180c077a);
  }
  .preview-media img, .preview-media video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .preview-media video { opacity: 0; pointer-events: none; }
  .preview-media video.playing { opacity: 1; }
  .preview-media button {
    z-index: 1;
    position: absolute;
    inset-inline-end: 16px;
    bottom: 16px;
    color: var(--base);
    background: linear-gradient(#ffdb50, #ffb608);
    box-shadow: 0 3px 16px #1c0c0866;
    font-size: 16px;
    font-weight: 800;
  }
  .preview-media button::before {
    content: "";
    width: 18px;
    height: 18px;
    mask: ${icon("resume")};
    background: currentColor;
  }
  .preview-media .clip-toggle {
    inset-inline: 16px auto;
    width: 44px;
    height: 44px;
    padding: 0;
    border-radius: 50%;
    color: white;
    background: #190e0ac9;
  }
  .clip-toggle:not(.paused)::before { mask: ${icon("pause")}; }
  .preview h2, .preview p {
    overflow-wrap: anywhere;
    margin: 12px 20px 0;
  }
  .preview p { margin-block: 4px 20px; color: #f2d6be; font-size: 16px; }
`;
