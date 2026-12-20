---
name: gamebudgie-game-development
description: Create and validate a standalone browser game using the GameBudgie SDK.
---

Use the CLI template or an existing static game directory. Define game.json with English title, stable ID and only required controls. Use at most four contiguous action labels. Use the SDK camera gestures, not a second competing camera handler. Lock the camera only during precise object manipulation. Use one readFrame call per update. Respect paused state, master volume and mute; unlock audio on a user gesture. Keep assets local, include attribution and avoid unlicensed content. Localize game text and labels without changing action order. Validate, build and preview the complete static output. Test keyboard, touch, viewport changes, focus loss, audio and lifecycle. Report untested devices and browsers.

Use await createGame with manifest, onLoad(game), onPlay(game), onPause(game), and onDispose(game). Supply optional onVolumeChange(game, volume, muted) and onLocaleChange(game, locale) as needed. Mount #game and the #canvas input scene by the end of onLoad. Read game.input and await game.storage calls. Never start the engine loop before onPlay. Grant bonuses only after a completed rewarded ad. Export web for trusted previews and gamebudgie for isolated uploads.
