import { chmod, cp, rm, mkdir, writeFile, readFile, glob } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"], {
  stdio: "inherit",
});
// The browser shell is a static template, separate from the Node CLI.
await cp("cli/site", "dist/cli/site", { recursive: true });
await chmod("dist/cli/gamebudgie.js", 0o755);

// An immutable baseline snapshot can pin itself without a circular source hash.
// Git dependency installs run prepare in the cloned checkout before npm packs it.
// Normal SDK development uses the explicit, retained baseline SHA in the templates.
await mkdir("dist/cli/starter", { recursive: true });
for (const file of ["project.json", "lock.json"]) {
  let contents = await readFile("templates/npm/" + file, "utf8");
  if (contents.includes("#sdk-snapshot")) {
    const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("Invalid starter snapshot revision");
    contents = contents.replaceAll("#sdk-snapshot", "#" + revision);
  }
  await writeFile("dist/cli/starter/" + file, contents);
}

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
