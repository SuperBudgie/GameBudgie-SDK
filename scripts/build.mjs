import { build } from "esbuild";
import { chmod, readFile, cp, rm, mkdir, writeFile, glob } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"], {
  stdio: "inherit",
});
await buildStyles();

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
  if (path.endsWith(".css.js")) continue;
  const output = "dist/" + path;
  await mkdir(dirname(output), { recursive: true });
  const target = relative(dirname(output), "dist/src/" + path)
    .split(sep)
    .join("/");
  const code = 'export * from "./' + target + '";\n';
  await writeFile(output, code);
  await writeFile(output.slice(0, -3) + ".d.ts", code);
}

/**
 * Resolve CSS dependencies at build time so shadow roots also work in offline exports.
 * Each stylesheet becomes a private ES module containing CSS text.
 */
async function buildStyles() {
  const outdir = "dist/src/assets/styles";
  const { outputFiles } = await build({
    entryPoints: ["src/assets/styles/*.css"],
    outdir,
    bundle: true,
    loader: { ".svg": "dataurl", ".webp": "dataurl", ".woff2": "dataurl" },
    write: false,
  });
  await mkdir(outdir, { recursive: true });
  for (const file of outputFiles) {
    // Keep the font's redistribution license with the embedded face in every export.
    let css = file.text;
    if (file.path.endsWith("wordmark.css")) {
      const license = await readFile(
        new URL(import.meta.resolve("@fontsource-variable/nunito/LICENSE")),
        "utf8",
      );
      css = "/* " + license + " */\n" + css;
    }
    await writeFile(file.path + ".js", "export default " + JSON.stringify(css) + ";\n");
  }
}
