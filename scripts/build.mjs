import { rm, mkdir, writeFile, glob } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.json"], {
  stdio: "inherit",
});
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
