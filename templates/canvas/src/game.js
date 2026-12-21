import { createGame } from "../_sdk/index.js";

const response = await fetch(new URL("../game.json", import.meta.url));
if (!response.ok) throw new Error("Manifest load failed");
const manifest = await response.json();
let play, pause, dispose, volumeChange;
let settings = { volume: 1, muted: true };
await createGame({
  manifest,
  async onLoad(instance) {
    const root = document.querySelector("#game"),
      canvas = document.querySelector("#scene");
    const ctx = canvas.getContext("2d");
    const input = instance.input;
    const player = { x: 0.5, y: 0.5 };
    let star = { x: 0.7, y: 0.3 },
      score = 0,
      last = 0,
      raf = 0,
      audio,
      master;
    try {
      score = (await instance.storage.get("best")) ?? 0;
    } catch {
      /* Storage is optional. Start with a zero score if unavailable. */
    }
    let collected = 0;

    // Create the audio context inside a user gesture to satisfy browser playback policies.
    function unlock() {
      if (!audio) {
        audio = new AudioContext();
        master = audio.createGain();
        master.connect(audio.destination);
        applyAudio();
      }
      if (!instance.paused) audio.resume().catch(() => {});
    }

    function applyAudio() {
      if (master) {
        const { volume, muted } = settings;
        master.gain.value = muted || instance.paused ? 0 : volume;
      }
    }

    function chime() {
      if (!audio || audio.state !== "running") return;
      const oscillator = audio.createOscillator(),
        gain = audio.createGain();
      oscillator.frequency.setValueAtTime(660, audio.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(990, audio.currentTime + 0.12);
      gain.gain.setValueAtTime(0.13, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.18);
      oscillator.connect(gain);
      gain.connect(master);
      oscillator.start();
      oscillator.stop(audio.currentTime + 0.2);
    }

    volumeChange = (volume, muted) => {
      settings = { volume, muted };
      applyAudio();
    };
    root.addEventListener("pointerdown", unlock);
    root.addEventListener("keydown", unlock);
    pause = () => {
      cancelAnimationFrame(raf);
      applyAudio();
      audio?.suspend().catch(() => {});
    };
    play = () => {
      applyAudio();
      audio?.resume().catch(() => {});
      last = 0;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    };
    dispose = () => {
      cancelAnimationFrame(raf);
      root.removeEventListener("pointerdown", unlock);
      root.removeEventListener("keydown", unlock);
      audio?.close().catch(() => {});
    };

    function frame(now) {
      // Clamp long frames and discard time spent paused when the animation restarts.
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        dpr = Math.min(2, devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      // Draw in CSS pixels while the backing store follows display density.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!instance.paused) {
        const state = input.readFrame(),
          speed = state.actions.action1.held ? 0.55 : 0.28;
        player.x = Math.max(0.04, Math.min(0.96, player.x + state.movement.x * speed * dt));
        player.y = Math.max(0.06, Math.min(0.94, player.y + state.movement.y * speed * dt));
        if (Math.hypot((player.x - star.x) * w, (player.y - star.y) * h) < 26) {
          collected++;
          chime();
          star = { x: 0.12 + Math.random() * 0.76, y: 0.12 + Math.random() * 0.62 };
          if (collected > score) {
            score = collected;
            instance.storage.set("best", score).catch(() => {
              /* Retain the session score. */
            });
          }
          instance.reportResult({ outcome: "complete", score: collected });
        }
      }
      ctx.fillStyle = "#142b43";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#25435c";
      for (let x = 0; x < w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.fillStyle = "#f9cf65";
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          r = i % 2 ? 6 : 15;
        const x = star.x * w + Math.cos(a) * r,
          y = star.y * h + Math.sin(a) * r;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#6dd9e8";
      ctx.beginPath();
      ctx.arc(player.x * w, player.y * h, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "white";
      ctx.font = "600 18px system-ui";
      ctx.fillText("★ " + collected + " / " + score, 16, 28);
      raf = requestAnimationFrame(frame);
    }
  },
  onPlay() {
    play?.();
  },
  onPause() {
    pause?.();
  },
  onDispose() {
    dispose?.();
  },

  onVolumeChange(_game, volume, muted) {
    volumeChange?.(volume, muted);
  },
});
