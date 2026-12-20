# GameBudgie SDK

An engine-independent, Apache-2.0 browser game SDK for desktop, mobile and standalone static deployment. English is the official documentation and fallback UI language.

**Mission:** AI-assisted game creation — build once, play consistently, publish everywhere. The first-party player and consistent desktop/mobile input experience come first. Multi-platform publishing uses independent runtime adapters and build-time exporters; see the architecture roadmap for planned capabilities.

**Status:** 0.1 development foundation; APIs are not yet stable. No platform account, backend, analytics or game engine is required.

## Quick start

Node.js 22+ is required for the development CLI.

```sh
npm install
npm test
node cli/gamebudgie.mjs create my-game
node cli/gamebudgie.mjs dev my-game
node cli/gamebudgie.mjs build my-game my-game-site
node cli/gamebudgie.mjs pack my-game my-game-package
```

Open the URL printed by dev. The preview is a snapshot; restart the command after edits. Deploy the complete site directory to any HTTP(S) static host. Pack produces a portable game directory, not a ZIP archive. The output must be a new directory outside the source. The CLI copies compiled SDK files locally; it does not fetch CDN scripts. To test the 3D wireframe camera example, run `node cli/gamebudgie.mjs dev examples/camera-lab`.

### Starfall Cay

After installing dependencies, run `npm run prepare:three`. Preview with `node cli/gamebudgie.mjs dev examples/starfall` or build a standalone site with `node cli/gamebudgie.mjs build examples/starfall starfall-site`. Open the preview URL in a browser with WebGL 2.

Guide the puffin to three stars, jump to reach the floating star, then approach the lighthouse and light the beacon. A gold arrow points toward the next objective when it is off screen.

| Action | Desktop | Touch |
| --- | --- | --- |
| Move relative to camera | WASD or arrow keys | Left stick |
| Orbit | Drag the scene | Drag or enable the camera joystick |
| Zoom | Mouse wheel | Pinch |
| Jump | Space | Jump |
| Light the beacon | Shift | Light |

Starfall Cay and 3D Parking Challenge share the pinned Three.js development dependency. The preparation script copies the browser modules and MIT license into each example. Starfall generates its meshes locally, so the built game needs no CDN and the SDK has no runtime dependency on Three.js.

### Orbit Match

Run `node cli/gamebudgie.mjs dev examples/orbit-match` or build with `node cli/gamebudgie.mjs build examples/orbit-match orbit-site`. Tap a piece, then drag it to the matching outline. Drag the background to pan, and pinch or use the wheel to zoom. Tap away to deselect.

The example uses SDK taps for selection and locks the camera while the game owns the drag. A wrong drop, cancellation, pause or focus loss returns the piece home and restores camera gestures. The third match reports a win. Reset starts another round.

### Relay Command

Run `node cli/gamebudgie.mjs dev examples/relay` or `node cli/gamebudgie.mjs build examples/relay relay-site`. Select a drone, then tap the map to send it to a destination. Match both letters to bring the relays online. Tap a single selected drone again to deselect; repeated taps on overlapping drones cycle through them. Drag to pan even during selection, pinch or scroll to zoom, and use Center (Space) to restore the view. Orders continue while you command the other drone.

### Physics Car Challenge

Run `node cli/gamebudgie.mjs dev examples/physics-car` or build with `node cli/gamebudgie.mjs build examples/physics-car car-site`. Drive through numbered gates using continuous throttle and steering, with Brake and Boost actions.

### 3D Parking Challenge

Run `npm run prepare:three` after installing dependencies, then `node cli/gamebudgie.mjs dev examples/three-parking` or build with `node cli/gamebudgie.mjs build examples/three-parking parking-site`. Three.js is a pinned example-only dependency; its modules and MIT license are copied into the static game. WebGL 2 is required.

## Input

```ts
import { createGameSDK } from "@gamebudgie/sdk";
const sdk = await createGameSDK({ manifest });
const input = sdk.createInput({ root, scene });
sdk.ready();
sdk.start();

function update(dt: number) {
  if (sdk.paused) return;
  const frame = input.readFrame();
  move(frame.movement.x, frame.movement.y, dt);
  if (frame.actions.action1.pressed) jump();
}
```

The manifest is the single source of input configuration. A game can omit all controls. The root is a positioned container; the scene is its child. For direct input only, skip creating input entirely. For the independent input API, import from `@gamebudgie/sdk/input`.

```json
{
  "schemaVersion": 1,
  "id": "my-game",
  "title": "My Game",
  "version": "0.1.0",
  "entry": "index.html",
  "input": {
    "movement": "joystick",
    "camera": { "type": "orbit" },
    "actions": ["Jump", "Attack"]
  },
  "translations": {
    "es": { "title": "Mi juego", "actions": ["Saltar", "Atacar"] }
  }
}
```

Action IDs are fixed: action1 through action4. Labels must be contiguous, nonempty and at most four. Movement exposes X/Y without axis configuration. The optional camera joystick is hidden by default; scene gestures remain enabled. Mobile action layout prioritizes the primary action rather than a physical controller diamond.

### Camera joystick direction

Push right to look or pan right and up to look or pan up.

Positive `rotateRate` and `panRate` components steer the view right and down. Multiply rates by elapsed seconds. When translating a board, subtract the camera movement from its screen position. Drag deltas follow the pointer.

## Audio and lifecycle

```ts
const unsubscribe = sdk.audio.onChange(({ volume, muted }) => {
  setMasterVolume(muted ? 0 : volume);
});
sdk.addEventListener("pause", () => pauseGame());
sdk.addEventListener("resume", () => resumeGame());
sdk.addEventListener("dispose", () => destroyGame());
```

Read sdk.paused initially; a hosted game starts paused until the host state arrives. Stop simulation and audio while paused. The game owns mixing, playback and browser user-gesture audio unlocking. Local storage is game-ID namespaced and may be unavailable in third-party frames.

## Internationalization

The player uses BCP 47 locale tags, browser preference by default, per-field fallback to English, and direction-aware shell layout. Built-in catalogs: English, Spanish, Simplified Chinese. Add catalogs with registerMessages and set the player locale with setLocale. Game labels and titles are localized through manifest translations; game-specific content remains the developer's responsibility. Translated action arrays must retain the original count and order.

## Deployment and security

The generated same-origin player is for trusted developer-authored games only. For a production platform, use an isolated game origin and never enable trustedLocal for untrusted uploads. The iframe bridge checks source, exact origin, protocol version and per-load session. It is not an authorization boundary for competitive scores. No npm release is published yet.

See [architecture and roadmap](docs/ARCHITECTURE.md) for contracts and remaining validation.

## Development checks

Run `npm run format` before committing. Run `npm run lint` to check formatting, JavaScript, strict TypeScript and TSDoc. Use `npm test` for the build and unit tests, then `npm run test:browser` for the packaged examples.

Document exported declarations and public members with a TSDoc summary. Describe units, ownership, side effects and failure cases where they affect callers. Use `@param name - description`, `@returns` and `@throws` for contracts that need detail. Use inline comments to explain decisions such as why a captured gesture must finish before another control takes over. Keep translations in catalogs or manifests. Generated SDK output and vendored libraries are excluded from style checks.

## Lifecycle and publishing

Call `ready()` once after loading. Call `start()` when play begins, `stop()` at the end of a round and `start()` again on replay. The game owns its loop. Host pause, hidden pages and ads suspend gameplay independently. Dispose the SDK on teardown.

**Storage migration.** Await `sdk.storage.get("best")`, `sdk.storage.set("best", score)` and `sdk.storage.remove("best")`. Missing keys resolve to undefined. JSON null is preserved. Handle StorageError.code for unavailable storage, read failures, write failures and invalid values. Each serialized value is limited to 256 KiB of UTF-8. No fallback silently redirects a failed save.

Check `sdk.ads.isSupported("rewarded")` before offering an ad. Grant a reward only if `await sdk.ads.show("rewarded")` returns `"completed"`. Both built-in exports return unavailable. No ad network is included.

Use `gamebudgie export web my-game site` for a trusted static site or `gamebudgie export gamebudgie my-game package-dir` for an isolated game upload. The build and pack aliases remain available. The CLI packages static game files with precompiled SDK modules. Build game TypeScript separately.

Optional game.json fields can declare local assets and required or optional capabilities.

```json
{
  "assets": ["game.js"],
  "capabilities": {
    "storage": { "required": true },
    "rewarded": { "required": false, "fallback": "Hide the bonus offer" }
  }
}
```

Both exporters provide a storage interface. Browser policy may still deny access at runtime. Unsupported required capabilities fail export. An optional capability needs a nonempty fallback description. Export diagnostics include a code, severity, message and affected file or field. Validation checks the source and generated files and removes failed output. See [architecture](docs/ARCHITECTURE.md) for isolation requirements.

### Connection and ad state

Use `const sdk = await createGameSDK({ manifest, signal })`. The optional AbortSignal cancels startup. A failed connection rejects the factory promise. Synchronous platform notification errors emit `platformerror` with the exception in `event.detail`. Cleanup continues independently.

`sdk.ads.isSupported(type)` checks platform capability. A supported placement can be requested when `sdk.ads.state` is `available`. While `presenting`, a second request returns unavailable. A timeout returns failed and changes state to `closure-unknown`. Gameplay stays suspended until the adapter calls the third argument to showAd, `confirmClosed()`, or the game is torn down. Late results cannot grant rewards. After teardown the state is `disposed`.

### Static dependency checks

The CLI follows script sources, stylesheet links, inline modules and relative module imports, re-exports and literal dynamic imports from the HTML entry. Paths must stay inside the game directory. Generated SDK imports are verified after packaging. List runtime resources in `assets`. Computed URLs, CSS dependencies, import maps, custom base URLs, bare module names and remote resources require separate testing. The HTML and module parsers run only in the CLI.
