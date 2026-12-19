import {mkdir,copyFile} from "node:fs/promises";
const target=new URL("../examples/three-parking/vendor/",import.meta.url);
await mkdir(target,{recursive:true});
for(const name of ["three.module.js","three.core.js"])await copyFile(new URL("../node_modules/three/build/"+name,import.meta.url),new URL(name,target));
await copyFile(new URL("../node_modules/three/LICENSE",import.meta.url),new URL("LICENSE",target));
