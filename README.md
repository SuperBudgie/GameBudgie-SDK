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
node cli/gamebudgie.mjs preview my-game-site
node cli/gamebudgie.mjs pack my-game my-game-package
```

Open the URL printed by dev. It watches game files, rebuilds a validated static snapshot, and reloads the player after successful edits. Failed rebuilds report diagnostics and keep the last good snapshot. Preview serves an existing build without watching or injecting reload code. Both servers bind to loopback, optionally accepting `--port 4174`. This is full-page live reload, not state-preserving hot module replacement. Deploy the complete site directory to any HTTP(S) static host. Pack produces a portable game directory, not a ZIP archive. The output must be a new directory outside the source. The CLI copies compiled SDK files locally; it does not fetch CDN scripts. To test the 3D wireframe camera example, run `node cli/gamebudgie.mjs dev examples/camera-lab`.

### CLI workflow

After installing the SDK CLI (or invoking the checkout's `node cli/gamebudgie.mjs`), run these commands from a game directory:

| Command | Purpose |
| --- | --- |
| `gamebudgie create my-game [directory]` | Scaffold from outside the game |
| `gamebudgie dev` | Watch source and run the first-party player |
| `gamebudgie validate` | Validate manifest and source layout |
| `gamebudgie build` | Produce a static website in the sibling `<directory>-site` |
| `gamebudgie preview` | Serve that website without rebuilding |
| `gamebudgie export gamebudgie` | Produce an upload package in the sibling `<directory>-gamebudgie` |

Explicit source and output paths remain supported. Output directories must not already exist. No per-game build script or framework dependency is required. The CLI is not yet published to npm.

### Game source layout

`gamebudgie create <game-id> [directory]` scaffolds a complete, runnable canvas starter in a new directory. Omit the directory to create a folder named after the game ID in the current directory. For a collection of games, use `gamebudgie create my-game games/my-game`.

```text
my-game/
├── game.json        # Manifest, controls, translations and asset declarations
├── index.html       # Game entry and #game / #scene elements
├── style.css        # Game presentation
├── src/
│   └── game.js      # SDK lifecycle and game logic
└── assets/          # Local images, audio, fonts and other media
```

Adapt the starter to DOM, Canvas or WebGL. Add game-specific modules in `src/` and local media in `assets/`. Keep manifest asset paths relative to the game root. Keep tests and project build tools outside the static source directory; they are not intended for deployment. The SDK CLI owns validation, preview and all platform exports. No game-specific packaging JavaScript or copied SDK runtime belongs in game source. Existing static games with valid manifests and dependency paths remain supported.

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
import { createGame } from "@gamebudgie/sdk";

const game = await createGame({
  manifest,
  async onLoad(game) {
    const progress = await game.storage.get("progress").catch(() => undefined);
    await engine.load(game.input, progress, game.locale);
  },
  onPlay() { engine.play() },
  onPause() { engine.pause() },
  onVolumeChange(game, volume, muted) { engine.setGain(muted ? 0 : volume) },
  onDispose() { engine.destroy() }
});
```

The example assumes your engine implements the methods shown. Mount a positioned `#game` element. For controls provide a child `#scene` (a canvas or DOM scene) by the end of onLoad. A game without input configuration needs no scene. The same game and input handles are available during loading and after startup. Read `game.input.readFrame()` once per frame. For independent input use `@gamebudgie/sdk/input`.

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

### Standard desktop and mobile input

Game code reads `game.input.readFrame()` once per simulation update. Keyboard and virtual controls feed the same logical state; labels do not change key bindings.

| Logical control | Desktop keyboard | Mobile |
| --- | --- | --- |
| Move | WASD or arrow keys | Left joystick or D-pad |
| action1 | Space | Primary action |
| action2 | Left or right Shift | Second action |
| action3 | J | Third action |
| action4 | E | Fourth action |
| Camera | Mouse drag / wheel | Scene gestures or optional camera stick |

Only declared movement and action slots are bound. Joystick movement is normalized; D-pad movement is cardinal, with horizontal priority for equal input. Direction aliases do not increase movement strength. Multiple physical sources holding one action do not generate duplicate press edges. Keyboard input is game-focused and is cancelled on pause or focus loss. Focused on-screen buttons also support Space/Enter for accessibility. Escape is a player pause shortcut, not a game action.

Use native pointer events for direct object selection, drag or puzzle taps. Do not register independent gameplay WASD, arrow, or action-key handling for the same logical controls.

### Camera joystick direction

Push right to look or pan right and up to look or pan up.

Positive `rotateRate` and `panRate` components steer the view right and down. Multiply rates by elapsed seconds. When translating a board, subtract the camera movement from its screen position. Drag deltas follow the pointer.

## Audio and lifecycle

The SDK waits for onLoad, binds controls from the manifest, synchronizes volume and signals readiness. For both initial playback and resume, the SDK reports gameplay start only after onPlay returns successfully. Initialization, load or playback failures invalidate readiness and emit a player error with phase, code and message. Restart creates a new session. Both onVolumeChange and onLocaleChange are optional. A paused preload waits for permission. Stop timers and simulation in onPause and release resources in onDispose. The game owns its engine loop and audio unlock. The SDK combines temporary mute with the saved preference.

Only onLoad may return a promise. Keep onPlay, onPause, onDispose, onVolumeChange and onLocaleChange synchronous. Returning a promise fails the current load or playback phase. During disposal the SDK logs the violation and finishes cleanup.
Existing synchronous functions declared with a void return type can be passed directly. With strictNullChecks enabled, TypeScript rejects directly supplied async handlers. The runtime also checks callbacks whose return types were erased by a void annotation.

Set loadTimeoutMs on createPlayer to a positive integer in milliseconds (default 20000). Timeout removes the frame immediately and emits an error with detail.code LOAD_TIMEOUT. Call player.restart() for a fresh session. Restart and await player.dispose() allow connected games up to 500 ms to acknowledge synchronous cleanup. Frames without a connection are removed immediately. Forced teardown, abrupt navigation and browser termination cannot guarantee onDispose.

Import `createPlayer` from `@gamebudgie/sdk/player`. Set `autoplay: false` to preload. Use play(), pause(), setVolume(), setMuted(), setLocale(), setCameraJoystickVisible(), restart() and dispose(). Restart loads a fresh session.

## Internationalization

The player uses BCP 47 locale tags, browser preference by default, per-field fallback to English, and direction-aware shell layout. Built-in catalogs: English, Spanish, Simplified Chinese. Add catalogs with registerMessages and set the player locale with setLocale. Game labels and titles are localized through manifest translations; game-specific content remains the developer's responsibility. Translated action arrays must retain the original count and order.

## Deployment and security

The generated same-origin player is for trusted developer-authored games only. For a production platform, use an isolated game origin and never enable trustedLocal for untrusted uploads. The iframe bridge checks source, exact origin, protocol version and per-load session. It is not an authorization boundary for competitive scores. No npm release is published yet.

See [architecture and roadmap](docs/ARCHITECTURE.md) for contracts and remaining validation.

## Development checks

Run `npm run format` before committing. Run `npm run lint` to check formatting, JavaScript, strict TypeScript and TSDoc. Use `npm test` for the build and unit tests, then `npm run test:browser` for the packaged examples.

Document exported declarations and public members with a TSDoc summary. Describe units, ownership, side effects and failure cases where they affect callers. Use `@param name - description`, `@returns` and `@throws` for contracts that need detail. Use inline comments to explain decisions such as why a captured gesture must finish before another control takes over. Keep translations in catalogs or manifests. Generated SDK output and vendored libraries are excluded from style checks.

## Lifecycle and publishing

**Storage migration.** Await `game.storage.get("best")`, `game.storage.set("best", score)` and `game.storage.remove("best")`. Missing keys resolve to undefined. JSON null is preserved. Handle StorageError.code for unavailable storage, read failures, write failures and invalid values. Each serialized value is limited to 256 KiB of UTF-8. No fallback silently redirects a failed save.

Check `game.ads.isSupported("rewarded")` before offering an ad. Grant a reward only if `await game.ads.show("rewarded")` returns `"completed"`. Both built-in exports return unavailable. No ad network is included.

Use `gamebudgie export web my-game site` for a trusted static site or `gamebudgie export gamebudgie my-game package-dir` for an isolated game upload. The build and pack aliases remain available. The CLI packages static game files with precompiled SDK modules. Build game TypeScript separately.

Optional game.json fields can declare local assets and required or optional capabilities.

```json
{
  "assets": ["src/game.js", "style.css"],
  "capabilities": {
    "storage": { "required": true },
    "rewarded": { "required": false, "fallback": "Hide the bonus offer" }
  }
}
```

Both exporters provide a storage interface. Browser policy may still deny access at runtime. Unsupported required capabilities fail export. An optional capability needs a nonempty fallback description. Export diagnostics include a code, severity, message and affected file or field. Validation checks the source and generated files and removes failed output. See [architecture](docs/ARCHITECTURE.md) for isolation requirements.

### Connection and ad state

Pass an optional AbortSignal to cancel startup. A failed connection or load rejects createGame. Handle partial initialization in onDispose. Cancel engine-owned async work when torn down.

`game.ads.isSupported(type)` checks platform capability. A supported placement can be requested when `game.ads.state` is `available`. While `presenting`, a second request returns unavailable. A timeout returns failed and changes state to `closure-unknown`. Gameplay stays suspended until the adapter calls the third argument to showAd, `confirmClosed()`, or the game is torn down. Late results cannot grant rewards. After teardown the state is `disposed`.

### Static dependency checks

The CLI follows script sources, stylesheet links, inline modules and relative module imports, re-exports and literal dynamic imports from the HTML entry. Paths must stay inside the game directory. Generated SDK imports are verified after packaging. List runtime resources in `assets`. Computed URLs, CSS dependencies, import maps, custom base URLs, bare module names and remote resources require separate testing. The HTML and module parsers run only in the CLI.
