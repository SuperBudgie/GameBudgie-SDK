# Architecture and roadmap

## Module boundaries

The first release uses one npm package with independent ESM subpath exports to simplify static builds and avoid cross-package version drift. Protocol, input, SDK, player and CLI are separate modules. The main GameBudgie website is not part of this repository.

## Input contract

- Movement: joystick or D-pad, X right and Y down, normalized vector magnitude at most one. Keyboard WASD/arrows. No axis declaration.
- Actions keep their manifest order. Slots 1–4 use A, X, Y, B and Space, J, K, Shift respectively. The desktop guide places them at bottom, left, top and right. Touch controls place X, Y and B in an arc around A. Optional `input.mouseActions` maps left and right mouse presses on the scene to X and Y.
- Physical controllers remain outside the current SDK. A future standard gamepad adapter would map the four slots to button indices 0, 2, 3 and 1 respectively.
- Action pressed/released are consumed edges, held is persistent. Ordered edges include cancellation; cancellation is never a normal release. One readFrame consumer per game loop.
- Camera: pan-zoom, orbit, free-look. Drag deltas in normalized scene units for pan and radians for rotate. Rates are per second; zoom is logarithmic, positive zooms in. Free-look does not zoom. Mouse wheel and two-pointer pinch zoom where supported.
- When camera is enabled, use the SDK tap event for scene selection and ignore raw drag events for manipulation. When the game enters a precise manipulation state, disable camera input; new gestures belong to the game. Existing captured gestures must finish before ownership changes. The game must stop camera inertia/follow itself.
- No camera resolver, manual mode switch or engine-specific adapters. Touch controls use independent pointer captures. Native pointer events remain the game's responsibility when no camera is configured.

## Player contract

The host sends a versioned state snapshot containing pause, audio, locale and optional camera joystick override. The game sends hello, ready and untrusted results. The host checks origin/source/session. Local visibility and host pause are combined. Restart reloads the frame. Storage is local, not cloud-backed. Standalone direct entry has no host toolbar; CLI build --platform web wraps it in the same player.

## Simplified publishing architecture

GameBudgie enables AI-assisted H5 game creation: build once, play consistently, publish everywhere. Prioritize the first-party experience over third-party integrations. Keep one engine-independent package.

Four boundaries:

- SDK: input, lifecycle, audio, locale, storage and optional ads; owns shared state and semantics.
- Player: first-party host UI and iframe lifecycle; standalone builds reuse it.
- PlatformAdapter: the sole runtime platform boundary; translates platform events and service calls.
- PlatformExporter: Node-side compilation, validation and packaging for a destination.

Keep browser and Node implementations together under `platforms/<platform>/adapter.ts` and `platforms/<platform>/exporter.ts`. The CLI loads compiled exporters. A generated binding selects the browser factory at export time. The npm entry uses the default binding in `src/binding.ts`. The runtime receives only the flat interface defined in `src/platform.ts`. Web and GameBudgie share the first-party adapter. Third-party exports omit the first-party player unless required. Select the adapter at build time; never bundle unrelated platform SDKs.

### Production trust boundary

Sharing an adapter does not imply sharing a deployment policy. Same-origin execution and trustedLocal are restricted to trusted developer builds. Production GameBudgie must embed untrusted games in sandboxed iframes on an isolated game origin (separate from the authenticated host); never enable trustedLocal for uploads. Permit scripts and only the sandbox permissions needed by the game. If same-origin permission is necessary for game-origin storage and exact-origin messaging, it must never grant access to the host origin. Prevent navigation or redirects into the host origin. The host owns sandbox, origin allowlists, CSP/network restrictions and credential isolation; platform credentials and privileged storage stay outside the frame. The bridge validates source, exact origin, protocol version, per-load session and the schema of every accepted message. Scores and results are untrusted.

Production acceptance: use two distinct HTTP origins, verify a valid handshake, reject malformed payloads and wrong source/origin/version, restart and reject the old session, and demonstrate that game scripts cannot read host DOM or host storage. Also verify the production configuration rejects same-origin untrusted launches.

### Runtime contract

The adapter delivers snapshots through one ordered connection. The SDK rejects initialization after 15 seconds.

```ts
interface PlatformAdapter {
  initialize(
    onEvent: (event: PlatformEvent) => void,
    signal: AbortSignal,
  ): Promise<void>;
  dispose(): void;
  ready(): void;
  start(): void;
  stop(): void;
}
```

Optional storage and ad methods extend this same interface. The first event is a complete snapshot (host pause, audio, locale and camera joystick override); subsequent events are ordered snapshots or updates. The adapter registers upstream listeners before obtaining initial state, buffers/reconciles concurrent updates and never emits an older snapshot after a newer update. Initialization resolves only after the initial snapshot is delivered. The SDK registers its receiver before initialization, starts suspended, and accepts no input or effective gameplay until initialization succeeds. Failure rejects initialization, aborts listeners and disposes the adapter; no silent standalone fallback for a requested platform. Disposal during initialization aborts the signal, rejects pending initialization, ignores subsequent callbacks and releases resources exactly once, including resources acquired after cancellation. Preserve validated iframe snapshots, Escape pause requests, disposal and result reporting when extracting the existing bridge.

The public entry point is createGame(GameOptions). After platform initialization, onLoad receives the same Game object returned to the caller. Its stable input handle binds after loading. Only the internal runtime calls ready, start and stop. The player uses createPlayer and consumes gameplay-start and gameplay-stop messages. Gameplay represents permission to run, including menus, so it cannot measure exact per-level engagement.

Keep input neutral until loading finishes. Combine host, visibility and ad pauses. Call onPlay for initial playback and every resume, onPause on suspension and onDispose once for teardown. Readiness indicates loading completed. Report gameplay start only after synchronous onPlay succeeds. A terminal failure clears readiness and playing state before the player emits error. Optional onVolumeChange receives effective mute. Optional onLocaleChange handles later locale changes. A player restart creates a new frame session.

Acceptance: pause during pending initialization cannot be overwritten by stale initial state; initialization failure and disposal release listeners and suppress late callbacks. Start, hide the page, acquire ad pause, stop, release ad pause and restore visibility: no effective start until the next explicit start.

The asynchronous storage API provides get<T>(key): Promise<T | undefined>, set(key, value): Promise<void>, remove(key): Promise<void>. Undefined means a missing key only; unavailable storage rejects with STORAGE_UNAVAILABLE, and failed operations reject with STORAGE_READ_FAILED or STORAGE_WRITE_FAILED (including removal). Invalid JSON/oversize writes reject with STORAGE_INVALID_VALUE. Preserve game-ID namespacing and the 256 KiB UTF-8 encoded value limit. Adapter storage methods operate on strings and must be implemented as a complete group. Browser storage is permitted only where platform policy allows it; do not silently fall back after a platform write fails. Await initialization before reading saves.

Ads are optional: interstitial or rewarded, with completed, skipped, unavailable or failed results. Never grant a reward without confirmed completion. Allow one active request; a concurrent request returns unavailable. Each request owns a unique pause token and settles exactly once. Timeout and disposal settle failed and ignore late results. Timeout retains the pause until explicit closure. The default presentation deadline is 60 seconds. An adapter can set adTimeoutMs. After timeout the adapter must verify closure before calling the third showAd argument, confirmClosed(), to release the pause without awarding a reward. A timeout does not assert that the platform has closed its ad; independent platform pause remains authoritative. Do not admit another ad until the adapter confirms the previous presentation is inactive or the runtime is recreated. Acceptance: timeout followed by late success while host remains paused must not grant a reward, resume gameplay or settle twice. No ad aggregation or cloud backend.

### Export contract

PlatformExporter exposes id, capabilities, adapterEntry, export(context) and validate(context). Use ordinary shared functions rather than separate builder, packager or validator frameworks. The CLI uses build [source] [output] [--platform html|web|gamebudgie]. Web produces a static site. GameBudgie produces a ZIP of the validated package. The default HTML build bundles that same staged game into a standalone document. Run validate(context) at two explicit stages (source and artifact). Source validation checks manifest/schema, safe entry and asset paths, required capabilities, target configuration and applicable platform constraints. Artifact validation checks entry layout, referenced assets, package size/type, target adapter inclusion, absence of unrelated adapters and forbidden dependencies, and target-specific packaging rules. Validate the actual final package before publishing it to the requested output; errors leave no successful output. Preserve existing path safety and no-overwrite behavior. Each exporter declares its supported capabilities. Shared validation compares manifest requirements against that list.

Return structured diagnostics with stable code, severity (error or warning), message and optional file or manifest field. A missing required capability is an error; an optional unavailable capability is a warning only when a documented fallback exists. Declare requirements explicitly in game metadata as needed; do not infer them from source text. Record target rules and official source/version when known. Export validation does not imply platform certification.

Prioritize GameBudgie and standalone web, then evaluate CrazyGames and GamePix as initial commercial candidates. Verify official requirements, eligibility, licensing and monetization before committing to integrations. Use small adapter stubs and official platform testing, not full simulators. Playgama is a conceptual reference only: no dependency, fork or copied code.

### Migration and acceptance

1. Extract the current iframe bridge without changing protocol or input behavior; run existing unit and browser regression suites.
2. Add lifecycle reporting and optional services with explicit API migration tests.
3. Extract first-party exporter from the CLI; preserve path validation.
4. Add independently validated commercial platform exporters and adapters, with real platform testing before compatibility claims.
5. Update AI skill, examples and API documentation alongside each implemented change.

Both first-party exporters select the same browser adapter. They verify declared assets, file types and sizes against the source and SDK distribution, the manifest and the selected binding. No first-party maximum package size is imposed. Dynamic URLs and arbitrary third-party code inside game files are outside this validation. The SDK provides the optional ad contract. No ad provider or third-party distribution integration ships here.

## Development priorities

1. Foundation: validate config, input state, virtual controls, camera gestures, player, locale fallback, CLI and representative examples.
2. Browser integration: automated desktop/mobile tests for simultaneous touches, capture cancellation, pause, restart, camera lock, locale switching, focus and audio. Test Safari and Android/iOS real devices.
3. More representative games: direct drag puzzle, RTS selection, physics car and a Three.js game. Evaluate mobile control ergonomics before stabilizing API.
4. Developer inspector, packaging validation, documentation and AI game development skill.
5. Physical gamepad mapping, accessibility and remapping, production cross-origin hosting, optional analytics and sharing extensions.

No competitive leaderboard, cloud storage, game engine or main site is included. Ad providers remain optional.

The host removes timed-out frames immediately (LOAD_TIMEOUT, default 20000 ms). On restart or disposal it transfers a dedicated MessagePort with the dispose request. The adapter acknowledges after synchronous teardown. The host forces removal after 500 ms without acknowledgement. Abrupt navigation can bypass cleanup. Only onLoad may return a promise. The SDK observes rejected promises from all other hooks and treats async implementations as callback errors. Disposal errors are logged without blocking teardown.

## Game project scaffold

Creation generates a UUID v4 using Node crypto. Runtime storage uses this immutable ID. The lowercase name is a renameable slug independent of display names and package paths. Publishers should enforce ID uniqueness and ownership at upload because a copied manifest carries the same UUID.


The SDK CLI creates the standard game source layout with root game.json, index.html and style.css, src/game.js and assets/. The optional destination argument allows creation inside a game collection. Existing custom layouts remain valid if all references resolve. Platform export orchestration belongs to the SDK CLI. Keep game-specific tests and tooling outside the source directory so packages contain only the static game and SDK runtime.


### Developer workflow

The CLI and platform exporters compile together under strict TypeScript. CLI sources import sibling platform modules using NodeNext relative imports. The npm binary points to `dist/cli/gamebudgie.js`. The build copies browser templates from `cli/site` to `dist/cli/site`. Game exports exclude the Node CLI tree from the browser runtime. The web exporter copies the two shell assets separately.

The CLI is the sole owner of creating, validating, building, serving and exporting static game projects. Development watches source changes and builds fresh validated snapshots with the web exporter. The outer player reloads only after a successful rebuild; invalid edits keep the last working snapshot. The server binds to loopback. Open the standalone document directly. Default outputs are sibling files or directories outside the source. This intentionally avoids a framework-specific bundler, per-game exporter or backend.

Keyboard aliases and virtual controls feed the same logical input channels. Direction aliases are deduplicated; D-pad snapping uses the same horizontal tie rule on keyboard and touch. Game code reads the logical frame, not raw gameplay key codes. Native pointer interactions remain engine-owned.

A trusted single-file build embeds the shared player and a srcdoc game frame. Each restart creates a fresh private MessageChannel and session. The adapter obtains its endpoint from the same-origin frame element. Hosted games continue to require source, origin and session validation. Never pass untrusted uploads as embeddedHtml. Fullscreen targets the player container so controls remain accessible.
