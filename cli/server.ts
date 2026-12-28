import { ignoredSourcePath } from "../platforms/source.js";
import type { PlatformExporter } from "../platforms/exporter.js";
import { createReadStream, watch, type FSWatcher } from "node:fs";
import { mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { output, within } from "../platforms/shared.js";

type Snapshot = { root: string; revision: number; entry: string };
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const revisionPath = "/__gamebudgie_dev/version";
function reloadScript(revision: number) {
  return `<script>setInterval(async()=>{try{const r=await fetch("${revisionPath}",{cache:"no-store"});if(r.ok&&await r.text()!== "${revision}")location.reload()}catch{}},500)</script>`;
}

// The server only reads completed static artifacts, never source files.
// The development-only reload script is injected into the outer shell response.
async function serve(port: number, getSnapshot: () => Snapshot, close: () => Promise<void>) {
  const diagnostics = await readFile(new URL("./site/viewport.js", import.meta.url), "utf8");
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405).end();
        return;
      }
      const pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
      const { root, revision, entry } = getSnapshot();
      if (pathname === revisionPath) {
        res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
        res.end(req.method === "HEAD" ? undefined : String(revision));
        return;
      }
      let path = resolve(root, "." + pathname);
      if (!within(root, path)) {
        res.writeHead(403).end();
        return;
      }
      // Check the real directory before selecting its index, then check the final file.
      path = await realpath(path);
      if (!within(root, path)) {
        res.writeHead(403).end();
        return;
      }
      if ((await stat(path)).isDirectory()) path = await realpath(join(path, "index.html"));
      if (!within(root, path) || !(await stat(path)).isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": mime[extname(path)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      if (path === join(root, "index.html")) {
        res.end((await readFile(path, "utf8")).replace("</body>", reloadScript(revision) + "</body>"));
        return;
      }
      if (path === entry) {
        // Run inside the local game so custom entry paths and nested boards work alike.
        res.end((await readFile(path, "utf8")) + "<script>" + diagnostics + "</script>");
        return;
      }
      createReadStream(path)
        .on("error", () => res.destroy())
        .pipe(res);
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(404).end();
    }
  });
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    server.closeAllConnections();
    await close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  server.once("error", async (error) => {
    console.error(error.message);
    process.exitCode = 1;
    await stop();
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (address && typeof address !== "string") console.log("Game preview: http://127.0.0.1:" + address.port);
  });
}

/** Watch a game source directory and serve validated development snapshots. */
export async function dev(directory: string, port: number, exporter: PlatformExporter) {
  const source = await realpath(directory);
  const temp = await mkdtemp(join(tmpdir(), "gamebudgie-"));
  let snapshot: Snapshot;
  let previous: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<void> | undefined;
  let watcher: FSWatcher | undefined;
  let revision = 0,
    dirty = false,
    closed = false;

  async function rebuild() {
    const next = ++revision;
    // Build into a fresh directory; failed edits leave the preceding game intact.
    const root = await output(source, join(temp, String(next)), exporter);
    if (previous) await rm(previous, { recursive: true, force: true });
    previous = snapshot?.root;
    const { entry } = JSON.parse(await readFile(join(root, "game/game.json"), "utf8"));
    snapshot = { root, revision: next, entry: join(root, "game", entry) };
  }

  function schedule() {
    dirty = true;
    clearTimeout(timer);
    if (closed || pending) return;
    timer = setTimeout(() => {
      dirty = false;
      pending = rebuild()
        .then(() => console.log("Game rebuilt"))
        .catch((error) => console.error("Rebuild failed: " + error.message))
        .finally(() => {
          pending = undefined;
          if (dirty && !closed) schedule();
        });
    }, 150);
  }

  const close = async () => {
    closed = true;
    watcher?.close();
    clearTimeout(timer);
    await pending;
    await rm(temp, { recursive: true, force: true });
  };
  try {
    watcher = watch(source, { recursive: true }, (_event, file) => {
      if (!file || !ignoredSourcePath(file)) schedule();
    });
    watcher.on("error", (error) => console.error("Source watch failed: " + error.message));
    pending = rebuild();
    await pending;
    pending = undefined;
    if (dirty) schedule();
    await serve(port, () => snapshot, close);
  } catch (error) {
    pending = undefined;
    await close();
    throw error;
  }
}
