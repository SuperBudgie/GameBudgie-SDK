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

## Simplified publishing architecture (approved direction, implementation pending)

GameBudgie enables AI-assisted H5 game creation: build once, play consistently, publish everywhere. Prioritize the first-party experience over third-party integrations. Keep one engine-independent package.

Four boundaries:

- SDK: input, lifecycle, audio, locale, storage and optional ads; owns shared state and semantics.
- Player: first-party host UI and iframe lifecycle; standalone builds reuse it.
- PlatformAdapter: the sole runtime platform boundary; translates platform events and service calls.
- PlatformExporter: Node-side compilation, validation and packaging for a destination.

Use `targets/<platform>/adapter.ts` and `targets/<platform>/exporter.ts`. Web and GameBudgie share the first-party adapter. Third-party exports omit the first-party player unless required. Select the adapter at build time; never bundle unrelated platform SDKs.

### Runtime contract

The proposed adapter is flat: initialize, dispose, ready, start, stop, getLocale, getAudioState and subscribe. Optional storage operations are implemented as a complete group; optional ads expose support and show operations. Events carry pause/resume, audio, locale and platform-specific camera preference changes. Preserve validated iframe snapshots, source/origin/session checks, Escape pause requests, disposal and result reporting when extracting the existing bridge. Initial state must be available without losing events during initialization.

Keep lifecycle and environment on the SDK instance rather than adding public managers: ready(), start(), stop(), paused, locale and pause/resume/locale listeners. Preserve existing EventTarget listeners and createInput during migration. The manifest remains the single source of input configuration. Replay continues to reload the iframe on the first-party player; do not require a second reset mechanism.

Track ready and playing separately from pause. Combine independent host, visibility and ad pause reasons; only resume when all are cleared. Clear input on suspension. Platform-specific gameplay reporting maps effective playing state without changing game semantics. Audio retains volume and muted independently; pause never overwrites preferences.

Storage retains game-ID namespacing, JSON validation and the existing size limit. A future asynchronous API requires an explicit migration of existing synchronous callers. Browser storage is permitted only where platform policy allows it. Ads are optional: interstitial or rewarded, with completed, skipped, unavailable or failed results. Never grant a reward without confirmed completion; serialize requests and release ad pause on failure. No ad aggregation or cloud backend.

### Export contract

PlatformExporter exposes id, adapterEntry, export(context) and validate(context). Use ordinary shared functions rather than separate builder, packager or validator frameworks. Keep existing CLI build and pack behavior during migration; add export <platform> to compile, validate and package in one operation. Build remains the standalone playable website command. Export validation does not imply platform certification.

Prioritize GameBudgie and standalone web, then evaluate CrazyGames and GamePix as initial commercial candidates. Verify official requirements, eligibility, licensing and monetization before committing to integrations. Use small adapter stubs and official platform testing, not full simulators. Playgama is a conceptual reference only: no dependency, fork or copied code.

### Migration and acceptance

1. Extract the current iframe bridge without changing protocol or input behavior; run existing unit and browser regression suites.
2. Add lifecycle reporting and optional services with explicit API migration tests.
3. Extract first-party exporter from the CLI; preserve existing build and pack outputs and path validation.
4. Add independently validated commercial platform exporters and adapters, with real platform testing before compatibility claims.
5. Update AI skill, examples and API documentation alongside each implemented change.

The design above is a roadmap, not a claim that third-party export or ads are implemented.

## Development priorities

1. Foundation: validate config, input state, virtual controls, camera gestures, player, locale fallback, CLI and representative examples.
2. Browser integration: automated desktop/mobile tests for simultaneous touches, capture cancellation, pause, restart, camera lock, locale switching, focus and audio. Test Safari and Android/iOS real devices.
3. More representative games: direct drag puzzle, RTS selection, physics car and a Three.js game. Evaluate mobile control ergonomics before stabilizing API.
4. Developer inspector, packaging validation, documentation and AI game development skill.
5. Physical gamepad mapping, accessibility and remapping, production cross-origin hosting, optional analytics and sharing extensions.

No competitive leaderboard, cloud storage, game engine or main site is included. Ads remain a planned optional platform capability.
