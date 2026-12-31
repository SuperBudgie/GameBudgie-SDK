# GameBudgie SDK

An engine-independent, Apache-2.0 browser game SDK for desktop, mobile and standalone static deployment. English is the official documentation and fallback UI language.

**Mission:** AI-assisted game creation — build once, play consistently, publish everywhere. The first-party player and consistent desktop/mobile input experience come first. Multi-platform publishing uses independent runtime adapters and build-time exporters; see the architecture roadmap for planned capabilities.

**Status:** The SDK is in active development. Its APIs may change before 1.0. No platform account, backend, analytics or game engine is required.

## Quick start

Node.js 22+ is required. After the SDK is published to npm, create an independent game with:

```sh
npx --package=@gamebudgie/sdk@latest gamebudgie create my-game
cd my-game
npm ci
npm run dev
npm run build
npm run build -- --platform web
npm run build -- --platform gamebudgie
```

For SDK contributors, use `npm ci`, `npm test`, and `npm run build` in this repository. The checkout CLI is `node dist/cli/gamebudgie.js`. Scaffolding requires the matching SDK version to be available from the npm registry or its cache; SDK tests use a temporary registry serving the actual packed candidate.

Development watches source files and reloads the player after each successful rebuild. Invalid edits preserve the last working snapshot. Use `--port 4174` to change the loopback port.

### Standalone Git projects

A game directory can also be the repository root. With the CLI on your PATH, run:

```sh
gamebudgie create demo
cd demo
git init
npm ci
npm run validate
npm run build
```

Each game owns its npm scripts, exact SDK version and lockfile. The CLI reads its own package version and resolves a fresh lockfile in an isolated temporary directory with workspaces and lifecycle scripts disabled. Commit both package files and run `npm ci` to reproduce the installation. Run `npm run dev` for live development. The build writes `../demo.html`. Run `gamebudgie build --help` for the other formats.

### Releasing the SDK

Run `npm run lint`, `npm test`, `npm run test:package` and `npm run test:browser`. The package test installs the real `npm pack` artifact through a temporary registry, then creates, installs and builds two independent generations. Review `npm pack --dry-run` before releasing. For the first publication, an authorized maintainer must own the `@gamebudgie` npm scope and publish the reviewed package with `npm publish --access public` (or use npm's staged publishing workflow). Configure npm Trusted Publishing for `SuperBudgie/GameBudgie-SDK`, workflow `publish.yml`, environment `npm` before subsequent releases. Publish from a reviewed main commit using a GitHub release tag matching the package version (for example, `v0.1.1`). Do not publish the same version twice.

At every depth the SDK skips `.git` (including worktree files), `.github`, `.gitignore`, package manifests and lockfiles, `node_modules`, `.DS_Store`, `.npmrc` and names beginning with `.env`. Matching is case-insensitive. The SDK does not interpret Git ignore patterns. Keep other private files outside the game source. References to excluded assets or modules fail the build. The generated `_sdk` directory remains reserved. Links and special files in included paths are rejected.


### CLI workflow

Run `gamebudgie build [source] [output] [--platform html|web|gamebudgie]` with the installed CLI or use the checkout commands above. From inside a game directory, source defaults to the current directory and output defaults to a sibling path.

| Command | Output |
| --- | --- |
| `gamebudgie create my-game` | Runnable starter directory |
| `gamebudgie dev` | Live development server |
| `gamebudgie validate` | Manifest and source layout checks |
| `gamebudgie build` or `build --platform html` | Single file `../my-game.html` for direct playback |
| `gamebudgie build --platform web` | Static site with the full player in `../my-game-site/` |
| `gamebudgie build --platform gamebudgie` | Upload ZIP with game.json at its root in `../my-game-gamebudgie.zip` |

Standalone builds allow only inline JSON data scripts inside `<template>`. Keep executable code in the main module so shared dependencies initialize once. Use `build --platform web` if templates need their own scripts.

The standalone HTML embeds the same player and toolbar as dev and web builds. Fullscreen toggles the entire player when the browser allows it. Share opens the native share sheet or a choice of social platforms for HTTP(S) games. Local files hide Share because they have no public link. Use embedded HTML only for trusted game code. Use one external module entry, relative imports, linked CSS, and local media referenced in HTML, CSS or literal `new URL("./asset.png", import.meta.url)` expressions. Stylesheet links retain their media rules and attributes. Use build --platform web for stylesheets with integrity hashes because bundling changes the CSS bytes. The standard manifest fetch is embedded. Dynamic requests, external services and generated URLs may still require a server. Test offline before sharing. Browser persistence on file URLs varies. Use web for projects needing HTTP or separate resources. The CLI never overwrites an existing output. ZIP and HTML assembly use memory proportional to the game size.

The previous export, pack and preview commands have been removed. Open the HTML directly or serve the web directory over HTTP.

### Game source layout

`gamebudgie create <name> [directory]` scaffolds a complete, runnable canvas starter in a new directory. Omit the directory to create a folder named after the game slug in the current directory. For a collection of games, use `gamebudgie create my-game games/my-game`.

### Game identity

`gamebudgie create my-game` assigns a random UUID v4 once. Commit it with the project. Renaming the game, translating it, changing the output format and rebuilding keep the same ID and saved-data namespace. Creating a second game with the same name generates a different ID. When forking a game, scaffold a fresh project and keep its new ID. A filesystem copy retains the original ID.

`name` is a URL and directory slug using lowercase ASCII letters, digits and single hyphens. Use `title` and `description` for the required English page metadata. The web and standalone builds write both fields into the HTML head before JavaScript runs. The player uses the title for its toolbar and sharing. Override either field in `translations.<locale>`. Read both via `localizedGame(manifest, locale)`.

**Migration.** Keep existing UUIDs. For older slug IDs, move the slug to `name`, generate an ID once with `node -p "crypto.randomUUID()"`, and keep the English title. Add a description. Rename any localized display `name` fields to `title`. Existing slug-keyed saves are not automatically imported. Never reuse the example UUID below.


```text
my-game/
├── package.json     # Local SDK dependency and commands
├── package-lock.json
├── game.json        # Manifest, controls, translations and asset declarations
├── index.html       # Game entry and #game / #scene elements
├── style.css        # Game presentation
├── src/
│   └── game.js      # SDK lifecycle and game logic
└── assets/          # Local images, audio, fonts and other media
```

Adapt the starter to DOM, Canvas or WebGL. Add game-specific modules in `src/` and local media in `assets/`. Keep manifest asset paths relative to the game root. Keep tests and project build tools outside the static source directory; they are not intended for deployment. The SDK CLI owns validation, development and all builds. No game-specific packaging JavaScript or copied SDK runtime belongs in game source. Existing static games with valid manifests and dependency paths remain supported.

### Starfall Cay

After installing dependencies, run `npm run prepare:three`. Preview with `node dist/cli/gamebudgie.js dev examples/starfall` or build a standalone site with `node dist/cli/gamebudgie.js build --platform web examples/starfall starfall-site`. Open the preview URL in a browser with WebGL 2.

Guide the puffin to three stars, jump to reach the floating star, then approach the lighthouse and light the beacon. A gold arrow points toward the next objective when it is off screen.

| Action | Desktop | Touch |
| --- | --- | --- |
| Move relative to camera | WASD or arrow keys | Left stick |
| Orbit | Drag the scene | Drag the scene |
| Zoom | Mouse wheel | Pinch |
| Jump | Space | Jump |
| Light the beacon | J | Light |

Starfall Cay and 3D Parking Challenge share the pinned Three.js development dependency. The preparation script copies the browser modules and MIT license into each example. Starfall generates its meshes locally, so the built game needs no CDN and the SDK has no runtime dependency on Three.js.

### Orbit Match

Run `node dist/cli/gamebudgie.js dev examples/orbit-match` or build with `node dist/cli/gamebudgie.js build --platform web examples/orbit-match orbit-site`. Tap a piece, then drag it to the matching outline. Drag the background to pan, and pinch or use the wheel to zoom. Tap away to deselect.

The example uses SDK taps for selection and locks the camera while the game owns the drag. A wrong drop, cancellation, pause or focus loss returns the piece home and restores camera gestures. The third match reports a win. Reset starts another round.

### Relay Command

Run `node dist/cli/gamebudgie.js dev examples/relay` or `node dist/cli/gamebudgie.js build --platform web examples/relay relay-site`. Select a drone, then tap the map to send it to a destination. Match both letters to bring the relays online. Tap a single selected drone again to deselect; repeated taps on overlapping drones cycle through them. Drag to pan even during selection, pinch or scroll to zoom, and use Center (Space) to restore the view. Orders continue while you command the other drone.

### Physics Car Challenge

Run `node dist/cli/gamebudgie.js dev examples/physics-car` or build with `node dist/cli/gamebudgie.js build --platform web examples/physics-car car-site`. Drive through numbered gates using continuous throttle and steering, with Brake and Boost actions.

### 3D Parking Challenge

Run `npm run prepare:three` after installing dependencies, then `node dist/cli/gamebudgie.js dev examples/three-parking` or build with `node dist/cli/gamebudgie.js build --platform web examples/three-parking parking-site`. Three.js is a pinned example-only dependency; its modules and MIT license are copied into the static game. WebGL 2 is required.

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
  "id": "fa36a680-4950-47aa-ba46-6cf67677d745",
  "name": "my-game",
  "title": "My Game",
  "description": "Jump over obstacles and defeat enemies.",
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

Action IDs are fixed: action1 through action4. Labels must be contiguous, nonempty and at most four. Movement exposes X/Y without axis configuration. Camera gestures start on the scene and leave the movement and action controls available. The desktop controller shows four equal buttons in a diamond. On touch screens, X, Y and B form an arc around the larger A button. Unused slots are dimmed on desktop and omitted from the shortcut list and touch controls.

### Standard desktop and mobile input

Game code reads `game.input.readFrame()` once per simulation update. Keyboard and virtual controls feed the same logical state; labels do not change key bindings.

| Logical control | Desktop keyboard | Mobile |
| --- | --- | --- |
| Move | WASD or arrow keys | Left joystick or D-pad |
| action1 (A, bottom) | Space | Primary action |
| action2 (X, left) | J | Second action |
| action3 (Y, top) | K | Third action |
| action4 (B, right) | Left or right Shift | Fourth action |
| Camera | Mouse drag / wheel | Drag / pinch |

Only declared movement and action slots are bound. Joystick movement is normalized; D-pad movement is cardinal, with horizontal priority for equal input. Direction aliases do not increase movement strength. Multiple physical sources holding one action do not generate duplicate press edges. Keyboard input is game-focused and is cancelled on pause or focus loss. Focused on-screen buttons also support Space/Enter for accessibility. Escape is a player pause shortcut, not a game action.

Use native pointer events for direct object selection, drag or puzzle taps. Do not register independent gameplay WASD, arrow, or action-key handling for the same logical controls.

### Camera gestures and continuous input

Declare `"camera": { "type": "orbit" }` in `input`. Drag to rotate in `orbit` and `free-look`, or to pan in `pan-zoom`. Pinch or scroll to zoom except in `free-look`. Use `game.input.camera.setEnabled(false)` during object manipulation and re-enable it when finished.

When upgrading from 0.5, remove `camera.showJoystick` from manifests, `cameraJoystick` from host snapshots and calls to `setCameraJoystickVisible()`. The SDK no longer renders a camera stick. Pointer gestures produce deltas. Continuous rates remain available for future devices and default to zero. Physical gamepads are not yet connected.

Positive `rotateRate` and `panRate` components steer the view right and down. Multiply rates by elapsed seconds. When translating a board, subtract the camera movement from its screen position. Drag deltas follow the pointer.

## Audio and lifecycle

The SDK waits for onLoad, binds controls from the manifest, synchronizes volume and signals readiness. For both initial playback and resume, the SDK reports gameplay start only after onPlay returns successfully. Initialization, load or playback failures invalidate readiness and emit a player error with phase, code and message. Restart creates a new session. Both onVolumeChange and onLocaleChange are optional. A paused preload waits for permission. Stop timers and simulation in onPause and release resources in onDispose. The game owns its engine loop and audio unlock. The SDK combines temporary mute with the saved preference.

Only onLoad may return a promise. Keep onPlay, onPause, onDispose, onVolumeChange and onLocaleChange synchronous. Returning a promise fails the current load or playback phase. During disposal the SDK logs the violation and finishes cleanup.
Existing synchronous functions declared with a void return type can be passed directly. With strictNullChecks enabled, TypeScript rejects directly supplied async handlers. The runtime also checks callbacks whose return types were erased by a void annotation.

Set loadTimeoutMs on createPlayer to a positive integer in milliseconds (default 20000). Timeout removes the frame immediately and emits an error with detail.code LOAD_TIMEOUT. Call player.restart() for a fresh session. Restart and await player.dispose() allow connected games up to 500 ms to acknowledge synchronous cleanup. Frames without a connection are removed immediately. Forced teardown, abrupt navigation and browser termination cannot guarantee onDispose.

Import `createPlayer` from `@gamebudgie/sdk/player`. Set `autoplay: false` to preload. Use play(), pause(), setVolume(), setMuted(), setLocale(), restart() and dispose(). Restart loads a fresh session.

## Internationalization

The player uses BCP 47 locale tags, browser preference by default, per-field fallback to English, and direction-aware shell layout. Built-in catalogs: English, Spanish, Simplified Chinese. Add catalogs with registerMessages and set the player locale with setLocale. Game labels and titles are localized through manifest translations; game-specific content remains the developer's responsibility. Translated action arrays must retain the original count and order.

## Deployment and security

The generated same-origin player is for trusted developer-authored games only. For a production platform, use an isolated game origin and never enable trustedLocal for untrusted uploads. The iframe bridge checks source, exact origin, protocol version and per-load session. It is not an authorization boundary for competitive scores.

See [architecture and roadmap](docs/ARCHITECTURE.md) for contracts and remaining validation.

## Development checks

Run `npm run format` before committing. Run `npm run lint` to check formatting, JavaScript, strict TypeScript and TSDoc. Use `npm test` for the build and unit tests, then `npm run test:browser` for the packaged examples.

Document exported declarations and public members with a TSDoc summary. Describe units, ownership, side effects and failure cases where they affect callers. Use `@param name - description`, `@returns` and `@throws` for contracts that need detail. Use inline comments to explain decisions such as why a captured gesture must finish before another control takes over. Keep translations in catalogs or manifests. Generated SDK output and vendored libraries are excluded from style checks.

## Lifecycle and publishing

**Storage migration.** Await `game.storage.get("best")`, `game.storage.set("best", score)` and `game.storage.remove("best")`. Missing keys resolve to undefined. JSON null is preserved. Handle StorageError.code for unavailable storage, read failures, write failures and invalid values. Each serialized value is limited to 256 KiB of UTF-8. No fallback silently redirects a failed save.

Check `game.ads.isSupported("rewarded")` before offering an ad. Grant a reward only if `await game.ads.show("rewarded")` returns `"completed"`. Both built-in exports return unavailable. No ad network is included.

Use `gamebudgie build --platform web my-game site` for a trusted static site or `gamebudgie build --platform gamebudgie my-game upload.zip` for an isolated game upload. Build game TypeScript separately.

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

All build formats validate local HTML media sources, poster images, responsive image candidates, stylesheet links, CSS imports and static CSS references in `url()`, `image-set()` and `-webkit-image-set()`, including inline styles. The CLI also follows scripts, inline modules, relative module imports, re-exports and literal dynamic imports from the HTML entry. Paths must stay inside the game directory. Generated SDK imports are verified after packaging. List runtime resources in `assets`. Computed URLs, import maps, custom base URLs, bare module names and remote resources require separate testing. The HTML and module parsers run only in the CLI.

### Project directories

Run commands inside the game or point them at any project directory. The CLI does not require a particular parent folder. Git installs need npm lifecycle scripts enabled to compile the SDK.

```sh
gamebudgie dev ./projects/demo
gamebudgie validate ./projects/demo
gamebudgie build ./projects/demo
gamebudgie build ./projects/demo --platform web
gamebudgie build ./projects/demo ./upload.zip --platform gamebudgie
```

The positional build form remains available. An explicit output is relative to the working directory. Create its parent first.

## Game-owned rounds and sharing

The game decides when a round ends, manages saves and progress, and draws its own completion UI.
Call `game.finish()` once per round. This sends a payload-free `finish` event to the player without pausing,
restarting, reporting scores or changing the scene. The separate `reportResult` API remains optional.
A standalone player without a listener simply ignores the event.

```js
// Game code, after rendering the game's own end screen.
game.finish();
shareButton.onclick = async () => {
  const status = await game.share({ text: "I drove 1,248 m!", image: screenshotBlob });
  if (status === "copied") showMessage("Link copied");
};
```

Use `game.share()` for a plain game link. The player owns the localized title and URL.
Game requests require confirmation in the player before native sharing or clipboard access.
Text is optional (2,000 UTF-16 units maximum). Optional PNG, JPEG or WebP blobs up to 5 MiB are
attached when supported. Clipboard fallback copies text and the link. Local files return `unavailable`.
Outcomes are `shared`, `copied`, `cancelled`, `unavailable` or `failed`.

```js
// Website code. Show the aggregate on previews and offer voting only after a round.
player.addEventListener("finish", () => offerOptionalRating());
```

Treat finish events as untrusted hints. The website owns prompt frequency, eligibility and storage.
Keep the rating action dismissible and leave replay available.

### Game-initiated sharing

Set `allowGameSharing: false` on `createPlayer` to disable game requests without affecting
the toolbar. A player admits one game request at a time. Dismissal or expiry triggers a
30-second cooldown, other outcomes a 3-second cooldown. Blocked requests resolve as
`unavailable`.

The dialog defaults to Cancel and previews the selected destination and supported content.
Copy link copies the displayed message and URL. Once confirmed, the dialog closes and the
browser operation determines the result. The adapter's 60-second deadline covers an
unresponsive host only. An acknowledged prompt has a 55-second host deadline, and neither
timer limits an active native share.

### Responsive game shell

The SDK bundles the mascot and toolbar icons locally. The toolbar sits above the game, and the
share dialog uses the same espresso background, cream text and amber actions. Labels follow the
player locale and remain available to assistive technology when controls collapse to icons.

In hosted shells, windowed Close calls `onClose` directly from preview, gameplay and pause.
It stays hidden without a handler and in standalone HTML files. Clicking outside the menu resumes a paused game or leaves
the preview visible. Muting disables the volume sliders and preserves the gain.

### Game viewport

The shell owns the iframe size. Keep the game inside the available viewport on
desktop, in portrait and landscape, and in fullscreen. Use a full-size `#game`
root and reserve the remaining space for `#scene` after laying out the HUD.
Use CSS Grid or Flexbox for DOM layouts and resize canvas drawing buffers when
their display size changes. Keep scrolling, pan and zoom within the board.
Move instructions and statistics into dialogs when space is limited.

Check at least 640 × 360, 960 × 540, 360 × 640 and 844 × 390.

On devices with a coarse primary pointer, tapping **Play game** requests fullscreen
for the player. Playback starts immediately, even if fullscreen is unavailable or denied.
Desktop play, autoplay, programmatic play and resume leave the current display mode unchanged.
The floating Close exits fullscreen without
reloading the game. Reserve the upper end corner for Menu and Close in fullscreen.

The playing SDK player handles configured keyboard shortcuts even when focus moves to ordinary page content.
Focusing an external form field or editable region pauses the game without taking focus away from that field.
Menu and Escape open a centered pause menu. Resume restores game focus. The virtual pad keeps gameplay active.
These rules apply within the document that mounts the player, including third-party pages using `createPlayer`.

Menu adjusts volume and mute during preview. Opening it during gameplay also pauses the
game and exposes Resume and Restart. Share and language stay with the title. On desktop, the shell
keeps the 16:9 game beside a scrollable controls panel on wide landscape screens without a coarse primary pointer. Games without movement or actions show the 3D Budgie flying a toy plane. Move the pointer over the panel or focus it and use the arrow keys. Click or press Enter for stars. The plane stays where you leave it. Reduced motion disables automatic blinking, trails and bursts.

The player loads the scene only while the desktop panel is visible. Web and standalone HTML builds omit the scene for games with movement or action controls. If you point such a shell at a game without controls, it shows the static poster. Keep the entire `_sdk` directory together when hosting a web export, including `companion/index.js` when present. Bare GameBudgie packages omit the scene. A static poster covers loading and browsers without WebGL 2 or gzip decompression. Hosts can override the panel with a child using `slot="companion"` on the player host.

The movement guide shows WASD and the arrow keys together. Standard shortcuts fit beside the stage. The panel scrolls if translated labels need more space. Narrow layouts and fullscreen hide the sidebar.
Drag the D-pad or joystick to move, or hold an enabled face button to perform its action.
Select toggles the player menu. Start launches the game from preview or toggles pause during play.
These two buttons belong to the player and never consume manifest action slots.
Touch devices retain their in-game controls.

### Optional game preview

Add either or both fields to `game.json`. Paths are relative to the game directory.

```json
{
  "cover": "assets/cover.webp",
  "video": "assets/preview.webm"
}
```

The player shows the localized title and description below the media. The clip loops inline with the game audio preferences. If autoplay requires silence, the
player retries muted without overwriting the saved preference. Use the center button to
pause or resume the clip and the bottom strip to seek or adjust sound. Find **Play game** in the lower-right corner. The cover stays visible
until playback begins and serves as the fallback when playback is blocked or
the viewer prefers reduced motion. Use PNG, JPEG, WebP or SVG for the cover
and WebM or MP4 for the clip. Keep clips short because standalone HTML embeds
both files.

The game preloads paused. **Play game** or `player.play()` releases the preview
and starts the game. Restarting after play skips the preview. Hosts can pass
`autoplay: true` to skip it from the outset. Games without preview media retain
their existing startup behavior. Creator profiles and ratings belong to the host.

## Relocating a web export

Run `gamebudgie build --platform web`. Serve the output unchanged for a trusted local game.
The generated HTML imports the self-contained `./_sdk/player.js` built during SDK packaging.
Keep this module on the trusted shell origin. To share it, serve one copy per SDK version
and update the HTML import path. Keep the SDK license with redistributed copies.

To isolate a game, move only `game/` to its own HTTPS origin and set
`data-game-base="https://example.game.superbudgie.com/"` on the exported main element.
Allow the shell origin to fetch game.json via CORS and embed the entry in an iframe.
Use publisher-controlled URLs only. Never derive the base from query parameters.
The exporter enables trustedLocal only for matching origins.

Without a manifest, `await createPlayer({ root, gameBase })` fetches game.json and updates
the document title and description. Same-origin programmatic callers must explicitly set
trustedLocal. Supplying a manifest retains the synchronous API.
The exported root emits `gameplaystart` for host history. Set `data-home="/"`
to navigate home in one click from any windowed state.

## Editing player assets

Edit the player and virtual controls in `src/assets/styles/player.css` and
`src/assets/styles/input.css`. Reference icons in `src/assets/icons/` and images
in `src/assets/images/` with relative CSS `url()` paths. Run `npm run build` to
resolve those paths and generate the private stylesheet modules for the shadow roots.
The web player and single-file export both include the artwork for offline use.
