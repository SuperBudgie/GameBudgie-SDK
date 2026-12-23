---
name: gamebudgie-game-development
description: Research, design, implement, playtest and export polished desktop and mobile browser games with GameBudgie SDK.
---

# Game creation workflow

Build once, play consistently, publish everywhere. Prioritize the first-party experience. Use English for source, documentation and fallback UI; keep translations separate. Read the SDK README and architecture documentation for the installed version before implementing.

## 1. Research and brief

For a new game, identify its audience, search intent, comparable games, core loop, differentiator and replay motivation. When research tools are available, inspect at least three relevant games and record sources, observations and dates. Separate observed facts from hypotheses; never invent traffic or playtest results. If research is unavailable, state that limitation and proceed with explicit assumptions. Do not copy proprietary art, levels, branding or code.

Define the objective, win/loss conditions, difficulty progression, first-session onboarding, desktop and touch controls, visual direction, audio plan and performance targets. Prefer a small complete game over a large unfinished one. For existing games, preserve requested mechanics and scope; research only what is relevant to the change.

## 2. Implement

For a new game, run `npx --package=@gamebudgie/sdk@latest gamebudgie create <name> [directory]` after publication, or use the installed CLI. The SDK checkout CLI requires its exact package version to be resolvable from npm. Run npm ci in the new project and commit package.json and package-lock.json. Use npm run dev, npm run validate and npm run build there. Start from its default layout: root game.json, index.html and style.css, src/game.js and assets/. Use an existing static directory for changes to an existing game. Keep game-specific modules under src/ and media under assets/. The SDK CLI owns validation, live-reloading dev, build, and platform packaging; do not create a game-specific export script or copy SDK internals. Choose DOM, Canvas or WebGL according to gameplay needs. Keep game logic separate from rendering and platform services. Use local assets with documented licenses; declare runtime assets in game.json. Avoid backend dependencies unless explicitly requested.

Keep the SDK-generated UUID stable in game.json. Use name as the slug. Write an English title and description for the page, then override either field under translations.<locale>. Declare only required controls. Use at most four contiguous action labels. Use SDK camera gestures, not competing handlers. Lock the camera only during precise object manipulation. Use one readFrame call per update. Keep action order stable across locales.

Read game.input.readFrame() once per update for configured movement and actions. WASD/arrows map to movement, Space/Shift/J/E map to action1–action4. Never duplicate these bindings in game code. Native pointers remain appropriate for direct object interaction.

Use await createGame with manifest, onLoad(game), onPlay(game), onPause(game), and onDispose(game). Optional hooks are onVolumeChange(game, volume, muted) and onLocaleChange(game, locale). Only onLoad may be asynchronous. Mount #game and, for configured input, its child #scene by the end of onLoad. Never start simulation before onPlay. Stop simulation on pause, release resources on disposal, and avoid duplicate loops. Await game.storage calls and handle unavailable storage. Grant bonuses only after a completed rewarded ad.

Provide readable objectives, responsive feedback, meaningful progression, restart and replay. Include appropriate sound effects and background music unless the brief excludes them. Unlock audio on a user gesture; respect effective mute and volume, and suspend audio on pause. Do not add competing platform-level controls.

## 3. Validate and playtest

From the SDK checkout with Node.js 22 or newer, install dependencies and run npm test to build and test the SDK. Use the CLI with the actual game directory and fresh output directories:

```sh
node dist/cli/gamebudgie.js validate my-game
node dist/cli/gamebudgie.js dev my-game
node dist/cli/gamebudgie.js build my-game
node dist/cli/gamebudgie.js build --platform web my-game my-game-site
node dist/cli/gamebudgie.js build --platform gamebudgie my-game my-game.zip
```

Dev rebuilds on edits. Open the standalone HTML offline, and extract the upload ZIP for isolated testing. Test the packaged web output over HTTP, not just source files. The web export is a trusted preview; production uploads require an isolated game origin.

Use automated tests for deterministic rules, scoring, progression, saves and regressions. Use browser interaction tests for the following acceptance gates:

- Complete a real gameplay loop, including success, failure where applicable, and replay.
- Verify keyboard and mouse plus touch, including simultaneous controls where relevant.
- Inspect narrow portrait, landscape and desktop layouts; check clipping, legibility, safe areas and control overlap.
- Verify pause/resume, focus loss, restart, disposal and absence of duplicate simulation loops.
- Verify actual sound output after interaction, mute, volume and pause behavior; inspect both music and effects where included.
- Check loading, missing assets, console errors, network failures and performance on representative hardware.
- Verify locale fallback and translated labels where translations are included.

Inspect screenshots and play the game where tools permit. Automated checks do not establish fun, visual polish, audible quality or physical-device performance. Record browser, viewport, input method and actual outcomes. Mark unavailable checks as not tested, not passed.

## 4. Improve and deliver

Fix blocking defects and repeat affected tests. Evaluate clarity, responsiveness, difficulty, visual consistency, audio balance and replay motivation against the brief. Do not treat a passing build as a finished game.

Deliver source, playable web output, isolated GameBudgie package, asset attribution and a concise acceptance report. Record each gate as pass, fail, not tested or not applicable with evidence or rationale. Include known defects, assumptions, performance measurements where available and next improvements. Do not claim third-party certification or publish without authorization. Use only exporters implemented in the installed SDK.
