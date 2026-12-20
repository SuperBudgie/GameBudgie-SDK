import { mkdir, copyFile } from "node:fs/promises";

// Keep both module files and their license together in each portable game package.
const three = new URL("../node_modules/three/", import.meta.url);
for (const example of ["three-parking", "starfall"]) {
  const target = new URL("../examples/" + example + "/vendor/", import.meta.url);
  await mkdir(target, { recursive: true });
  for (const name of ["three.module.js", "three.core.js"]) {
    await copyFile(new URL("build/" + name, three), new URL(name, target));
  }
  await copyFile(new URL("LICENSE", three), new URL("LICENSE", target));
}
