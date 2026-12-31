import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile, stat, symlink, cp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync, spawn } from "node:child_process";

import { unzipSync } from "fflate";
const cli = resolve("dist/cli/gamebudgie.js");

async function until(check, label) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out: " + label);
}

async function startServer(cwd, ...args) {
  const child = spawn(process.execPath, [cli, ...args, "--port", "0"], { cwd });
  let logs = "";
  child.stdout.on("data", (data) => (logs += data));
  child.stderr.on("data", (data) => (logs += data));
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const close = async () => {
    child.kill();
    await exited;
  };
  try {
    const url = await until(() => {
      if (child.exitCode !== null) throw new Error(logs);
      return logs.match(/Game preview: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    }, "server startup");
    return { url, logs: () => logs, close };
  } catch (error) {
    await close();
    throw error;
  }
}

test("dev rebuilds edits independently of built files", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-dev-"));
  const run = (directory, ...args) => execFileSync(process.execPath, [cli, ...args], { cwd: directory });
  let dev;
  try {
    run(cwd, "create", "demo");
    const source = join(cwd, "demo");
    execFileSync("git", ["init", "-q"], { cwd: source });
    await writeFile(join(source, ".env.local"), "PRIVATE_VALUE");
    run(source, "build");
    const standalone = await readFile(join(cwd, "demo.html"), "utf8");
    assert.ok(standalone.includes("data:image/webp;base64,"));
    assert.ok(standalone.includes("data:image/svg+xml"));
    assert.doesNotMatch(standalone, /\.\.\/(?:icons|images)\//);
    assert.doesNotMatch(standalone, /__gamebudgie_dev|<script[^>]+ src=/);
    assert.match(standalone, /data:application\/json/);
    for (const cmd of ["export", "pack", "preview"]) assert.throws(() => run(source, cmd));
    assert.throws(() => run(source, "build"), /EEXIST/);
    assert.throws(() => run(source, "build", "--platform", "unknown"), /Usage/);
    run(source, "build", "--platform", "web");
    const site = join(cwd, "demo-site");
    dev = await startServer(source, "dev");
    const revision = () => fetch(dev.url + "/__gamebudgie_dev/version").then((r) => r.text());
    assert.match(await (await fetch(dev.url)).text(), /__gamebudgie_dev/);
    assert.equal((await fetch(dev.url + "/game/.git/HEAD")).status, 404);
    assert.equal((await fetch(dev.url + "/game/.env.local")).status, 404);
    const initial = await revision();
    const css = join(source, "style.css");
    await writeFile(css, "body { color: red; }");
    const next = await until(async () => {
      const value = await revision();
      return value !== initial && value;
    }, "CSS rebuild");
    assert.match(await (await fetch(dev.url + "/game/style.css")).text(), /red/);
    assert.doesNotMatch(await readFile(join(site, "game/style.css"), "utf8"), /color: red/);
    const html = join(source, "index.html");
    const valid = await readFile(html, "utf8");
    await writeFile(html, '<script type="module" src="./assets/absent.js"></script>');
    await until(() => dev.logs().includes("Rebuild failed:"), "invalid edit diagnostic");
    assert.equal(await revision(), next);
    assert.equal(await (await fetch(dev.url + "/game/index.html")).text(), valid);
    await writeFile(html, valid);
    await until(async () => (await revision()) !== next, "recovered rebuild");
    await writeFile(join(source, "assets", "new.txt"), "new asset");
    await until(async () => (await fetch(dev.url + "/game/assets/new.txt")).ok, "asset change");
    assert.equal(await (await fetch(dev.url + "/game/assets/new.txt")).text(), "new asset");
  } finally {
    await dev?.close();

    await rm(cwd, { recursive: true, force: true });
  }
});

test("create, validate and build produce portable static files", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-test-"));
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, stdio: "pipe" });
  try {
    run("create", "demo");
    for (const file of ["game.json", "index.html", "style.css", "src/game.js"])
      assert.ok((await stat(join(cwd, "demo", file))).isFile());
    assert.ok((await stat(join(cwd, "demo", "assets"))).isDirectory());
    assert.equal(
      await readFile(join(cwd, "demo", "index.html"), "utf8").then((s) => s.includes("<title>Demo</title>")),
      true,
    );
    const manifest = JSON.parse(await readFile(join(cwd, "demo", "game.json"), "utf8"));
    assert.equal(manifest.name, "demo");
    const pkg = JSON.parse(await readFile(join(cwd, "demo/package.json"), "utf8"));
    const lock = JSON.parse(await readFile(join(cwd, "demo/package-lock.json"), "utf8"));
    assert.equal(pkg.name, manifest.name);
    assert.equal(lock.name, pkg.name);
    assert.equal(lock.packages[""].name, pkg.name);
    assert.deepEqual(lock.packages[""].devDependencies, pkg.devDependencies);
    assert.equal(
      pkg.devDependencies["@gamebudgie/sdk"],
      JSON.parse(await readFile("package.json", "utf8")).version,
    );
    for (const command of ["build", "dev", "validate"])
      assert.equal(pkg.scripts[command], "gamebudgie " + command);
    assert.equal(manifest.title, "Demo");
    assert.equal(manifest.description, "Play Demo in your browser.");
    assert.match(manifest.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    run("create", "demo", "other");
    const other = JSON.parse(await readFile(join(cwd, "other/game.json"), "utf8"));
    assert.notEqual(other.id, manifest.id);
    assert.deepEqual(manifest.assets, ["style.css", "src/game.js"]);
    assert.ok(Object.values(manifest.translations).every((value) => !value.title && !value.description));
    assert.throws(() => run("create", "another", "demo"), /Target already exists/);
    run("create", "nested-demo", "games/nested-demo");
    await writeFile(join(cwd, "games/nested-demo/assets/example.txt"), "local game asset");
    run("build", "--platform", "gamebudgie", "games/nested-demo", "nested-package");
    assert.equal(
      Buffer.from(unzipSync(await readFile(join(cwd, "nested-package")))["assets/example.txt"]).toString(),
      "local game asset",
    );
    // A rename changes the slug, never the storage identity.
    await writeFile(join(cwd, "demo/game.json"), JSON.stringify({ ...manifest, name: "renamed-demo" }));
    run("validate", "demo");
    run("build", "--platform", "web", "demo", "site");
    const shell = await readFile(join(cwd, "site/index.html"), "utf8");
    const mascot = await readFile("src/assets/images/mascot.webp", "base64");
    assert.ok(shell.includes(`rel="icon" type="image/webp" href="data:image/webp;base64,${mascot}"`));
    assert.ok(shell.includes("<title>Demo</title>"));
    assert.ok(shell.includes('data-game-base="./game/"'));
    assert.ok(shell.includes('from "./_sdk/player.js"'));
    await assert.rejects(stat(join(cwd, "site/player.js")), { code: "ENOENT" });
    assert.ok(shell.includes('<meta name="description" content="Play Demo in your browser."'));
    run("build", "--platform", "gamebudgie", "demo", "package.zip");
    for (const file of [
      "site/index.html",
      "site/_sdk/player.js",
      "site/game/game.json",
      "site/game/_sdk/index.js",
      "site/game/_sdk/LICENSE",
    ])
      assert.ok((await stat(join(cwd, file))).isFile());
    await assert.rejects(stat(join(cwd, "site/game/_sdk/cli")), { code: "ENOENT" });
    await assert.rejects(stat(join(cwd, "site/_sdk/companion")), { code: "ENOENT" });
    const archive = unzipSync(await readFile(join(cwd, "package.zip")));
    assert.ok(!Object.keys(archive).some((name) => name.startsWith("_sdk/cli/")));
    assert.ok(!Object.keys(archive).some((name) => name.includes("/companion/")));
    await assert.rejects(stat(join(cwd, "site/game/_sdk/src/companion")), { code: "ENOENT" });
    assert.equal(JSON.parse(await readFile(join(cwd, "site/game/game.json"), "utf8")).id, manifest.id);
    assert.equal(JSON.parse(Buffer.from(archive["game.json"]).toString()).id, manifest.id);
    assert.deepEqual(await readFile(join(cwd, "site/_sdk/LICENSE")), await readFile("LICENSE"));
    // The site shell comes from the installed CLI. Bare packs retain the game's own entry.
    assert.deepEqual(
      await readFile(join(cwd, "site/_sdk/player.js")),
      await readFile("dist/cli/site/player.js"),
    );
    assert.deepEqual(Buffer.from(archive["index.html"]), await readFile(join(cwd, "demo", "index.html")));
    assert.throws(() => run("build", "--platform", "web", "demo", "site"));
    assert.throws(() => run("build", "--platform", "web", "demo", "demo/nested"));
    await symlink(join(cwd, "site"), join(cwd, "demo", "escape"));
    assert.throws(() => run("validate", "demo"));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("both 3D examples package the installed Three.js modules and license", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-three-"));
  try {
    await mkdir(join(cwd, "scripts"));
    const script = "scripts/prepare-three-example.mjs";
    await cp(script, join(cwd, script));
    await symlink(resolve("node_modules"), join(cwd, "node_modules"), "junction");
    const games = ["starfall", "three-parking"];
    for (const game of games) {
      const source = join("examples", game);
      await cp(source, join(cwd, source), {
        recursive: true,
        filter: (path) => path !== join(source, "vendor"),
      });
    }
    execFileSync(process.execPath, [script], { cwd });
    for (const game of games) {
      execFileSync(
        process.execPath,
        [cli, "build", "--platform", "gamebudgie", join("examples", game), game + ".zip"],
        {
          cwd,
        },
      );
      for (const name of ["three.module.js", "three.core.js", "LICENSE"]) {
        const original = join("node_modules", "three", name === "LICENSE" ? "" : "build", name);
        assert.deepEqual(
          Buffer.from(unzipSync(await readFile(join(cwd, game + ".zip")))["vendor/" + name]),
          await readFile(original),
        );
      }
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("export validates capabilities and rejects a damaged artifact without leaving output", async () => {
  const { output } = await import("../dist/platforms/shared.js");
  const { exporter } = await import("../dist/platforms/gamebudgie/exporter.js");
  const cwd = await mkdtemp(join(tmpdir(), "gb-export-"));
  const source = join(cwd, "game"),
    dest = join(cwd, "out");
  try {
    await cp("templates/canvas", source, { recursive: true });
    const path = join(source, "game.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    manifest.capabilities = { storage: { required: true } };
    await writeFile(path, JSON.stringify(manifest));
    await assert.rejects(output(source, dest, { ...exporter, capabilities: [] }), /UNSUPPORTED_CAPABILITY/);
    manifest.capabilities.rewarded = { required: true };
    await writeFile(path, JSON.stringify(manifest));
    await assert.rejects(output(source, dest, exporter), /UNSUPPORTED_CAPABILITY/);
    manifest.capabilities.rewarded = { required: false, fallback: "Skip bonus" };
    manifest.assets = ["src/game.js"];
    await writeFile(path, JSON.stringify(manifest));
    const run = execFileSync(process.execPath, [cli, "build", "--platform", "gamebudgie", source, dest], {
      stdio: "pipe",
    });
    assert.match(run.toString(), /out/);
    const archive = unzipSync(await readFile(dest));
    assert.ok(archive["_sdk/index.js"]);
    assert.ok(!archive["_sdk/platforms/shared.js"]);
    await rm(dest, { recursive: true });
    await assert.rejects(
      output(source, dest, {
        ...exporter,
        async export(context) {
          await exporter.export(context);
          await rm(join(dest, "src/game.js"));
        },
      }),
      /MISSING_FILE/,
    );
    await assert.rejects(stat(dest), { code: "ENOENT" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
test("all builds reject missing HTML and transitive module references", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-links-"));
  try {
    const game = join(cwd, "game");
    await cp("templates/canvas", game, { recursive: true });
    await writeFile(
      join(game, "index.html"),
      '<script type="module" src="./missing.js"></script><link rel="stylesheet" href="./absent.css">',
    );
    for (const platform of ["html", "web", "gamebudgie"]) {
      const run = () =>
        execFileSync(process.execPath, [cli, "build", "--platform", platform, game, join(cwd, "out")], {
          stdio: "pipe",
        });
      assert.throws(run, /INVALID_DEPENDENCY/);
      await writeFile(join(game, "missing.js"), 'export * from "./absent.js?x=1"');
      assert.throws(run, /absent.js/);
      await rm(join(game, "missing.js"));
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("standalone asset detection only rewrites executable URL expressions", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-url-"));
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, stdio: "pipe" });
  try {
    run("create", "demo");
    const file = join(cwd, "demo/src/game.js");
    const original = await readFile(file, "utf8");
    const example = 'new URL("../assets/missing.png", import.meta.url)';
    await writeFile(
      file,
      original + "\n// " + example + "\n/* " + example + " */\nconsole.log(" + JSON.stringify(example) + ");",
    );
    await writeFile(
      file,
      (await readFile(file, "utf8")) +
        `
{ class URL {} console.log(${example}); }
    function custom(URL) { return ${example}; }
    import "./custom.js";`,
    );
    await writeFile(join(cwd, "demo/src/custom.js"), `class URL {} console.log(${example});`);
    run("build", "--platform", "html", "demo", "ok.html");
    await writeFile(
      file,
      original + '\nconsole.log(new URL(/* asset */ "../assets/missing.png", import.meta.url));',
    );
    assert.throws(() => run("build", "--platform", "html", "demo", "broken.html"), /missing.png/);
    await assert.rejects(stat(join(cwd, "broken.html")), { code: "ENOENT" });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("project commands accept arbitrary paths and keep builds outside sources", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-collection-"));
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, stdio: "pipe" });
  try {
    const dir = "my projects/one";
    run("create", "demo", dir);
    run("validate", dir);
    assert.throws(() => run("validate", dir, "typo"), /Usage: gamebudgie validate/);
    for (const cmd of ["validate", "dev", "build"]) assert.throws(() => run(cmd, "--game", "demo"));
    assert.throws(() => run("dev", dir, "--port", "65536"), /Expected a port/);
    assert.throws(() => run("dev", dir, "--port", "0", "--port", "1"), /only once/);
    assert.throws(() => run("dev", dir, "0", "--port", "1"), /only once/);
    const help = run("--help").toString();
    const buildHelp = run("build", "--help").toString();
    assert.match(buildHelp, /build .*\[source\] \[output\]/);
    assert.match(buildHelp, /--platform .*html, web, gamebudgie/);
    if (process.platform !== "win32") assert.equal(execFileSync(cli, ["--help"], { encoding: "utf8" }), help);
    assert.doesNotMatch(help, /--game/);
    run("build", dir);
    run("build", dir, "--platform", "web");
    run("build", "--platform", "gamebudgie", dir, "upload.zip");
    for (const path of ["my projects/one.html", "my projects/one-site/index.html", "upload.zip"])
      assert.ok((await stat(join(cwd, path))).isFile());
    for (const args of [
      ["--root", dir],
      ["--platform"],
      [dir, "--platform", "web", "--platform", "html"],
      [dir, "out", "extra"],
    ])
      assert.throws(() => run("build", ...args), /Usage/);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("Git projects exclude development files from every package", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "gb-repo-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const cwd = join(parent, "game");
  await cp("templates/canvas", cwd, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd });
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, stdio: "pipe" });
  const ignored = [
    ".git/HEAD",
    ".gitignore",
    ".github/workflows/test.yml",
    ".env",
    ".npmrc",
    "package.json",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "node_modules/test/_sdk/file.js",
    "assets/.DS_Store",
    "assets/.env.local",
    "assets/.git",
  ];
  for (const file of ignored.slice(1)) {
    await mkdir(join(cwd, file, ".."), { recursive: true });
    await writeFile(
      join(cwd, file),
      file.endsWith(".json") ? JSON.stringify({ private: true, marker: "PRIVATE_VALUE" }) : "PRIVATE_VALUE",
    );
  }
  await writeFile(join(cwd, "assets/logo.txt"), "logo");
  run("validate");
  run("build");
  run("build", "--platform", "web");
  run("build", "--platform", "gamebudgie");
  assert.doesNotMatch(await readFile(join(parent, "game.html"), "utf8"), /PRIVATE_VALUE/);
  const archive = unzipSync(await readFile(join(parent, "game-gamebudgie.zip")));
  assert.ok(archive["assets/logo.txt"]);
  for (const file of ignored) {
    assert.equal(archive[file], undefined, file);
    await assert.rejects(stat(join(parent, "game-site/game", file)), { code: "ENOENT" });
  }
});

test("excluded dependencies and reserved runtime directories report the offending paths", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-invalid-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await cp("templates/canvas", cwd, { recursive: true });
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, stdio: "pipe" });
  await mkdir(join(cwd, "_sdk"));
  assert.throws(() => run("build"), /"file":"_sdk"/);
  await rm(join(cwd, "_sdk"), { recursive: true });
  await writeFile(join(cwd, ".env.js"), "export default 1");
  await writeFile(join(cwd, "index.html"), '<script type="module" src="./.env.js"></script>');
  assert.throws(() => run("build"), /INVALID_DEPENDENCY.*\.env\.js/);
  const path = join(cwd, "game.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  manifest.assets = [".env.js"];
  await writeFile(path, JSON.stringify(manifest));
  assert.throws(() => run("validate"), /Excluded file in manifest/);
  assert.throws(() => run("build"), /"file":".env.js"/);
});

test("all formats reject missing or excluded media and CSS assets", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-media-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const game = join(cwd, "demo");
  await cp("templates/canvas", game, { recursive: true });
  await mkdir(join(game, "node_modules/art"), { recursive: true });
  await writeFile(join(game, "node_modules/art/logo.svg"), "<svg/>");
  await writeFile(join(game, "style.css"), '@import "./assets/nested.css";');
  await writeFile(
    join(game, "assets/nested.css"),
    'body { background: url("../node_modules/art/logo.svg?v=1#mark") }',
  );
  for (const fn of ["image-set", "-webkit-image-set"]) {
    await writeFile(
      join(game, fn + ".css"),
      `body {background-image: ${fn}("./node_modules/art/logo.svg" 1x)}`,
    );
  }
  for (const [markup, referrer, expected = /node_modules\/art\/logo\.svg/] of [
    ['<svg><filter><feImage href="./missing.png"/></filter></svg>', "index.html", /missing\.png/],
    ['<svg><filter><feImage xlink:href="./missing.png"/></filter></svg>', "index.html", /missing\.png/],
    ['<img src="./node_modules/art/logo.svg">', "index.html"],
    ['<link rel="stylesheet" href="./style.css">', "assets/nested.css"],
    ['<link rel="stylesheet" href="./image-set.css">', "image-set.css"],
    ['<link rel="stylesheet" href="./-webkit-image-set.css">', "-webkit-image-set.css"],
  ]) {
    await writeFile(join(game, "index.html"), markup);
    for (const platform of ["html", "web", "gamebudgie"]) {
      const output = join(cwd, platform);
      assert.throws(
        () =>
          execFileSync(process.execPath, [cli, "build", game, output, "--platform", platform], {
            stdio: "pipe",
          }),
        (error) => {
          const [issue] = JSON.parse(error.stderr.toString());
          assert.equal(issue.code, "INVALID_DEPENDENCY");
          assert.equal(issue.file, referrer);
          assert.match(issue.message, expected);
          return true;
        },
      );
      await assert.rejects(stat(output), { code: "ENOENT" });
    }
  }
});

test("static resource checks distinguish media and inline CSS from text and external URLs", async (t) => {
  const { dependencies } = await import("../dist/platforms/dependencies.js");
  const root = await mkdtemp(join(tmpdir(), "gb-static-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "logo.svg"), "<svg/>");
  await writeFile(
    join(root, "index.html"),
    `
 <picture><source srcset="data:image/png;base64,AAAA 1x, .github/banner.png 2x"><img src="logo.svg?v=1"></picture>
 <video poster="poster.jpg"><source src="clip.mp4"><track src="subs.vtt"></video>
 <audio src="audio.mp3"></audio><object data="shape.svg"></object>
 <svg><image href="art.png"/><use href="#icon"/></svg>
 <style>/* url(ignored) */ body { background:url(cover.png);content:"url(ignored)" }</style>
 <p style="background:url(.env.local)"></p>
 <img src="https://example.org/img.jpg"><a href="unrelated.html">Link</a>`,
  );
  const issues = await dependencies(root, "index.html", true);
  assert.deepEqual(
    issues.map((issue) => issue.message.split(": ").at(-1)),
    [
      ".github/banner.png",
      "poster.jpg",
      "clip.mp4",
      "subs.vtt",
      "audio.mp3",
      "shape.svg",
      "art.png",
      "cover.png",
      ".env.local",
    ],
  );
});

test("quoted image candidates are embedded offline without rewriting MIME descriptors", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-image-set-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await cp("templates/canvas", join(cwd, "game"), { recursive: true });
  await writeFile(join(cwd, "game/assets/logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const css = `body{background:IMAGE-SET("./assets/logo.svg" 1x type("image/svg+xml"),url("./assets/logo.svg") 2x)}
 .other{background:-webkit-image-set('./assets/logo.svg' 1x)}`;
  await writeFile(join(cwd, "game/style.css"), css);
  execFileSync(process.execPath, [cli, "build", "game"], { cwd });
  const doc = await readFile(join(cwd, "game.html"), "utf8");
  const encoded = doc.match(/data:text\/css;charset=utf-8;base64,([a-zA-Z0-9+/=]+)/);
  assert.ok(encoded);
  const bundled = Buffer.from(encoded[1], "base64").toString();
  assert.doesNotMatch(bundled, /logo\.svg/);
  assert.equal(bundled.match(/data:image\/svg\+xml/g)?.length, 3);
  assert.match(bundled, /type\(["']image\/svg\+xml["']\)/);
});

test("standalone requires an active module and rejects unsupported local embeds", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-inert-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await cp("templates/canvas", join(cwd, "demo"), { recursive: true });
  const entry = join(cwd, "demo/index.html");
  const html = await readFile(entry, "utf8");
  const reject = async (markup, pattern) => {
    await writeFile(entry, markup);
    assert.throws(
      () => execFileSync(process.execPath, [cli, "build", "demo"], { cwd, stdio: "pipe" }),
      pattern,
    );
  };
  await reject(
    html.replace(/<script.*<\/script>/, "<template><template>$&</template></template>"),
    /Standalone templates support only inline JSON scripts/,
  );
  await writeFile(join(cwd, "demo/extra.js"), "export const ready = true;");
  for (const script of [
    '<script type="module">import "./extra.js"</script>',
    '<script>import("./extra.js")</script>',
  ]) {
    await reject(
      html + "<template>" + script + "</template>",
      /Standalone templates support only inline JSON scripts/,
    );
  }
  await writeFile(entry, html + '<template><script type="application/json">{"ok":true}</script></template>');
  execFileSync(process.execPath, [cli, "build", "demo", "with-data.html"], { cwd, stdio: "pipe" });
  await reject(html + '<object data="./index.html"></object>', /Unsupported standalone object/);
  await writeFile(join(cwd, "demo/icon.svg"), "<svg/>");
  await reject(html + '<svg><use href="./icon.svg#badge"/></svg>', /external SVG <use>/);
});

test("registry scaffolding does not modify a parent npm workspace", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "gb-workspace-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  const workspace = join(directory, "workspace");
  await mkdir(workspace);
  const parent = JSON.stringify({ name: "workspace", private: true, workspaces: ["games/*"] });
  await writeFile(join(workspace, "package.json"), parent);
  const workspaceLock = join(workspace, "package-lock.json");
  const originalLock = '{"name":"workspace","lockfileVersion":3,"packages":{}}';
  for (const name of ["first", "second"]) {
    const target = join(workspace, "games", name);
    execFileSync(process.execPath, [cli, "create", name, target], { cwd: workspace, stdio: "pipe" });
    const pkg = JSON.parse(await readFile(join(target, "package.json"), "utf8"));
    const lock = JSON.parse(await readFile(join(target, "package-lock.json"), "utf8"));
    assert.equal(pkg.devDependencies["@gamebudgie/sdk"], version);
    assert.equal(lock.packages[""].devDependencies["@gamebudgie/sdk"], version);
    assert.equal(lock.packages["node_modules/@gamebudgie/sdk"].version, version);
    assert.match(lock.packages["node_modules/@gamebudgie/sdk"].integrity, /^sha512-/);
    assert.equal(await readFile(join(workspace, "package.json"), "utf8"), parent);
    if (name === "first") {
      await assert.rejects(stat(workspaceLock), { code: "ENOENT" });
      await writeFile(workspaceLock, originalLock);
    } else {
      assert.equal(await readFile(workspaceLock, "utf8"), originalLock);
    }
  }
  // Force an unpublished version using an isolated copy of the CLI.
  const snapshot = join(directory, "snapshot");
  await cp("dist", join(snapshot, "dist"), { recursive: true });
  await cp("templates", join(snapshot, "templates"), { recursive: true });
  await symlink(resolve("node_modules"), join(snapshot, "node_modules"), "junction");
  await writeFile(join(snapshot, "package.json"), '{"type":"module","version":"99.99.99"}');
  const failed = join(workspace, "games", "failed");
  assert.throws(() =>
    execFileSync(process.execPath, [join(snapshot, "dist/cli/gamebudgie.js"), "create", "failed", failed], {
      cwd: workspace,
      stdio: "pipe",
    }),
  );
  await assert.rejects(stat(failed), { code: "ENOENT" });
  assert.equal(await readFile(workspaceLock, "utf8"), originalLock);
  assert.equal(await readFile(join(workspace, "package.json"), "utf8"), parent);
  await assert.rejects(stat(join(workspace, "node_modules")), { code: "ENOENT" });
});

test("preview files are required across exporters and inlined in standalone HTML", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-preview-"));
  try {
    const game = join(cwd, "game");
    await cp("templates/canvas", game, { recursive: true });
    const path = join(game, "game.json");
    const manifest = JSON.parse(await readFile(path, "utf8"));
    const build = (platform) =>
      execFileSync(process.execPath, [cli, "build", "--platform", platform, game, join(cwd, "out.html")], {
        stdio: "pipe",
      });
    await writeFile(path, JSON.stringify({ ...manifest, cover: "cover.svg", video: "clip.webm" }));
    for (const platform of ["html", "web", "gamebudgie"])
      assert.throws(() => build(platform), /cover.svg|clip.webm/);
    const validate = () => execFileSync(process.execPath, [cli, "validate", game], { stdio: "pipe" });
    assert.throws(validate, /cover\.svg/);
    await writeFile(join(game, "cover.svg"), "<svg/>");
    assert.throws(validate, /clip\.webm/);
    await writeFile(join(game, "clip.webm"), "video fixture");
    validate();
    build("html");
    const output = await readFile(join(cwd, "out.html"), "utf8");
    assert.ok(output.includes("data:video/webm;base64," + Buffer.from("video fixture").toString("base64")));
    assert.ok(output.includes("data:image/svg+xml;base64," + Buffer.from("<svg/>").toString("base64")));
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("standalone HTML and web builds include the Blender mesh for companion games", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-companion-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const root = join(cwd, "demo");
  await cp("templates/canvas", root, { recursive: true });
  const mesh = (await readFile("src/assets/companion/budgie.gz", "base64")).slice(0, 80);
  const build = async (output) => {
    execFileSync(process.execPath, [cli, "build", "demo", output], { cwd, stdio: "pipe" });
    return readFile(join(cwd, output), "utf8");
  };
  assert.ok(!(await build("controller.html")).includes(mesh));
  const path = join(root, "game.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  delete manifest.input;
  delete manifest.translations;
  await writeFile(path, JSON.stringify(manifest));
  assert.ok((await build("pointer.html")).includes(mesh));
  execFileSync(process.execPath, [cli, "build", "--platform", "web", "demo", "site"], { cwd });
  assert.ok((await readFile(join(cwd, "site/_sdk/companion/index.js"), "utf8")).includes(mesh));
});
