# Architecture and roadmap

## Module boundaries

The first release uses one npm package with independent ESM subpath exports to simplify static builds and avoid cross-package version drift. Protocol, input, SDK, player and CLI are separate modules. The main GameBudgie website is not part of this repository.

## Input contract

- Movement: joystick or D-pad, X right and Y down, normalized vector magnitude at most one. Keyboard WASD/arrows. No axis declaration.
- Actions: action1–action4, mapped to Space, Shift, J, E. The future standard Gamepad API mapping is buttons 0–3 (bottom, right, left, top); left stick axes 0–1, right stick axes 2–3, D-pad buttons 12–15. Physical gamepad support is not implemented.
- Action pressed/released are consumed edges, held is persistent. Ordered edges include cancellation; cancellation is never a normal release. One readFrame consumer per game loop.
- Camera: pan-zoom, orbit, free-look. Drag deltas in normalized scene units for pan and radians for rotate. Rates are per second; zoom is logarithmic, positive zooms in. Free-look does not zoom. Mouse wheel and two-pointer pinch zoom where supported.
- When camera is enabled, use the SDK tap event for scene selection and ignore raw drag events for manipulation. When the game enters a precise manipulation state, disable camera input; new gestures belong to the game. Existing captured gestures must finish before ownership changes. The game must stop camera inertia/follow itself.
- No camera resolver, manual mode switch or engine-specific adapters. Touch controls use independent pointer captures. Native pointer events remain the game's responsibility when no camera is configured.

## Player contract

The host sends a versioned state snapshot containing pause, audio, locale and optional camera joystick override. The game sends hello, ready and untrusted results. The host checks origin/source/session. Local visibility and host pause are combined. Restart reloads the frame. Storage is local, not cloud-backed. Standalone direct entry has no host toolbar; CLI build wraps it in the same player.

## Development priorities

1. Foundation: validate config, input state, virtual controls, camera gestures, player, locale fallback, CLI and representative examples.
2. Browser integration: automated desktop/mobile tests for simultaneous touches, capture cancellation, pause, restart, camera lock, locale switching, focus and audio. Test Safari and Android/iOS real devices.
3. More representative games: direct drag puzzle, RTS selection, physics car and a Three.js game. Evaluate mobile control ergonomics before stabilizing API.
4. Developer inspector, packaging validation, documentation and AI game development skill.
5. Physical gamepad mapping, accessibility and remapping, production cross-origin hosting, optional analytics and sharing extensions.

No competitive leaderboard, ads, cloud storage, game engine or main site is included.
