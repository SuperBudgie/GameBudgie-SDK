import { build } from "esbuild";
import { chmod, cp, rm, mkdir, writeFile, glob } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"], {
  stdio: "inherit",
});
// Keep styles scoped to the shadow root without a network dependency in offline builds.
await build({
  entryPoints: ["src/player.css"],
  loader: { ".css": "text" },
  format: "esm",
  outfile: "dist/src/player.css.js",
});
// The browser shell is a static template, separate from the Node CLI.
await cp("cli/site", "dist/cli/site", { recursive: true });
// Bundle once per SDK release. The host must never import code from the game origin.
await build({
  entryPoints: ["dist/src/player.js"],
  outfile: "dist/cli/site/player.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
});
await chmod("dist/cli/gamebudgie.js", 0o755);

// Keep published subpaths and existing static game imports stable.
for await (const path of glob("**/*.js", { cwd: "dist/src" })) {
  const output = "dist/" + path;
  await mkdir(dirname(output), { recursive: true });
  const target = relative(dirname(output), "dist/src/" + path)
    .split(sep)
    .join("/");
  const code = 'export * from "./' + target + '";\n';
  await writeFile(output, code);
  await writeFile(output.slice(0, -3) + ".d.ts", code);
}
