import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile, stat, symlink, cp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const cli = resolve("cli/gamebudgie.mjs");

test("create, validate, build and pack produce portable static files", async () => {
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
    assert.equal(manifest.title, "Demo");
    assert.deepEqual(manifest.assets, ["style.css", "src/game.js"]);
    assert.ok(Object.values(manifest.translations).every((value) => !Object.hasOwn(value, "title")));
    assert.throws(() => run("create", "another", "demo"), /Target already exists/);
    run("create", "nested-demo", "games/nested-demo");
    await writeFile(join(cwd, "games/nested-demo/assets/example.txt"), "local game asset");
    run("export", "gamebudgie", "games/nested-demo", "nested-package");
    assert.equal(await readFile(join(cwd, "nested-package/assets/example.txt"), "utf8"), "local game asset");
    run("validate", "demo");
    run("build", "demo", "site");
    run("pack", "demo", "package");
    for (const file of [
      "site/index.html",
      "site/player.js",
      "site/game/game.json",
      "site/game/_sdk/index.js",
      "site/game/_sdk/LICENSE",
      "package/index.html",
      "package/_sdk/player.js",
    ])
      assert.ok((await stat(join(cwd, file))).isFile());
    assert.equal(JSON.parse(await readFile(join(cwd, "site/game/game.json"), "utf8")).id, "demo");
    // The site shell comes from the installed CLI. Bare packs retain the game's own entry.
    for (const file of ["index.html", "player.js"]) {
      assert.deepEqual(await readFile(join(cwd, "site", file)), await readFile(join("cli", "site", file)));
    }
    assert.deepEqual(
      await readFile(join(cwd, "package", "index.html")),
      await readFile(join(cwd, "demo", "index.html")),
    );
    assert.throws(() => run("build", "demo", "site"));
    assert.throws(() => run("build", "demo", "demo/nested"));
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
      execFileSync(process.execPath, [cli, "pack", join("examples", game), game], { cwd });
      for (const name of ["three.module.js", "three.core.js", "LICENSE"]) {
        const original = join("node_modules", "three", name === "LICENSE" ? "" : "build", name);
        assert.deepEqual(await readFile(join(cwd, game, "vendor", name)), await readFile(original));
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
    const run = execFileSync(process.execPath, [cli, "export", "gamebudgie", source, dest], {
      stdio: "pipe",
    });
    assert.match(run.toString(), /out/);
    await assert.rejects(stat(join(dest, "_sdk/platforms/shared.js")), { code: "ENOENT" });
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
test("both exports reject missing HTML and transitive module references", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "gb-links-"));
  try {
    const game = join(cwd, "game");
    await cp("templates/canvas", game, { recursive: true });
    await writeFile(
      join(game, "index.html"),
      '<script type="module" src="./missing.js"></script><link rel="stylesheet" href="./absent.css">',
    );
    for (const platform of ["web", "gamebudgie"]) {
      const run = () =>
        execFileSync(process.execPath, [cli, "export", platform, game, join(cwd, "out")], { stdio: "pipe" });
      assert.throws(run, /INVALID_DEPENDENCY/);
      await writeFile(join(game, "missing.js"), 'export * from "./absent.js?x=1"');
      assert.throws(run, /absent.js/);
      await rm(join(game, "missing.js"));
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
