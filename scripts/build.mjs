import { generate, parse } from "css-tree";
import { build } from "esbuild";
import { chmod, readFile, rm, mkdir, writeFile, glob } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"], {
  stdio: "inherit",
});
await buildStyles();

// The browser shell is a static template, separate from the Node CLI.
// Inline the header mascot so offline games and nested shell URLs need no favicon request.
const template = await readFile("cli/site/index.html", "utf8");
const mascot = await readFile("src/assets/images/mascot.webp", "base64");
await mkdir("dist/cli/site", { recursive: true });
await writeFile(
  "dist/cli/site/index.html",
  template.replace("mascot.webp", "data:image/webp;base64," + mascot),
);
// Keep the Blender mesh and textures in a single lazy module. Its data URLs
// also work when esbuild inlines the module for a standalone file.
await build({
  entryPoints: ["src/companion/index.ts"],
  outfile: "dist/src/companion/index.js",
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  loader: { ".gz": "binary", ".webp": "dataurl", ".glsl": "text" },
});
// Bundle once per SDK release. The host must never import code from the game origin.
await build({
  entryPoints: ["dist/src/player.js"],
  outfile: "dist/cli/site/player.js",
  external: ["./companion/index.js"],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
});
await chmod("dist/cli/gamebudgie.js", 0o755);

// Keep published subpaths and existing static game imports stable.
for await (const path of glob("**/*.js", { cwd: "dist/src" })) {
  if (path.endsWith(".css.js") || path.split(sep)[0] === "companion") continue;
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
    // Browsers can ignore @font-face inside a shadow root. Register fonts in the
    // document while keeping all player selectors scoped to the shadow tree.
    const sheet = parse(file.text);
    const faces = [];
    sheet.children.forEach((node, item, list) => {
      if (node.type === "Atrule" && node.name === "font-face") {
        faces.push(generate(node));
        list.remove(item);
      }
    });
    if (faces.length) {
      const license = await readFile(
        new URL(import.meta.resolve("@fontsource-variable/nunito/LICENSE")),
        "utf8",
      );
      faces.unshift("/* " + license + " */");
    }
    const moduleLines = [
      "export const fontFaces = " + JSON.stringify(faces.join("\n")) + ";",
      "export default " + JSON.stringify(generate(sheet)) + ";",
    ];
    await writeFile(file.path + ".js", moduleLines.join("\n") + "\n");
  }
}
