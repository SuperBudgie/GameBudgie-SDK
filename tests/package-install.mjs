import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const root = await mkdtemp(join(tmpdir(), "gb-package-"));
const dependency = "@gamebudgie/sdk";
const run = (cwd, ...args) => execFileSync("npm", args, { cwd, stdio: "inherit" });
try {
  const consumer = join(root, "consumer");
  await mkdir(consumer);
  await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true }));
  run(consumer, "install", "--no-audit", "--no-fund", dependency + "@" + version);
  run(consumer, "exec", "--", "gamebudgie", "create", "starter", "../starter");
  for (const name of ["starter", "another"]) {
    const directory = join(root, name);
    const pkg = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    const lock = JSON.parse(await readFile(join(directory, "package-lock.json"), "utf8"));
    const sdk = lock.packages["node_modules/" + dependency];
    assert.equal(pkg.devDependencies[dependency], version);
    assert.equal(lock.packages[""].devDependencies[dependency], version);
    assert.equal(sdk.version, version);
    assert.match(sdk.integrity, /^sha512-/);
    await stat(join(directory, ".gitignore"));
    run(directory, "ci", "--no-audit", "--no-fund");
    run(directory, "run", "validate");
    run(directory, "run", "build");
    await stat(join(root, name + ".html"));
    if (name === "starter") {
      run(directory, "run", "build", "--", "--platform", "web");
      run(directory, "run", "build", "--", "--platform", "gamebudgie");
      await stat(join(root, "starter-site/_sdk/player.js"));
      await stat(join(root, "starter-gamebudgie.zip"));
      await assert.rejects(stat(join(root, "starter-site/game/package.json")), { code: "ENOENT" });
      await assert.rejects(stat(join(root, "starter-site/game/_sdk/cli")), { code: "ENOENT" });
      run(directory, "exec", "--", "gamebudgie", "create", "another", "../another");
    }
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
