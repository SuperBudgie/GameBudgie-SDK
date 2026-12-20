---
name: gamebudgie-game-development
description: Create and validate a standalone browser game using the GameBudgie SDK.
---

Use the CLI template or an existing static game directory. Define game.json with English title, stable ID and only required controls. Use at most four contiguous action labels. Use the SDK camera gestures, not a second competing camera handler. Lock the camera only during precise object manipulation. Use one readFrame call per update. Respect paused state, master volume and mute; unlock audio on a user gesture. Keep assets local, include attribution and avoid unlicensed content. Localize game text and labels without changing action order. Validate, build and preview the complete static output. Test keyboard, touch, viewport changes, focus loss, audio and lifecycle. Report untested devices and browsers.

Use const sdk = await createGameSDK({ manifest }) before using platform services. Signal load completion with sdk.ready(), then use sdk.start() and sdk.stop() at round boundaries. Await storage operations and handle unavailable saves. Grant rewarded bonuses only on confirmed completion. Declare required assets and capability fallbacks in game.json. Export web for trusted previews and gamebudgie for isolated uploads. Check source and artifact diagnostics before delivery.
