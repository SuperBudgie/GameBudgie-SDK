import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,stat,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {execFileSync} from "node:child_process";
const cli=resolve("cli/gamebudgie.mjs");
test("create, validate, build and pack produce portable static files",async()=>{
  const cwd=await mkdtemp(join(tmpdir(),"gb-test-"));
  const run=(...args)=>execFileSync(process.execPath,[cli,...args],{cwd,stdio:"pipe"});
  try{
    run("create","demo");run("validate","demo");run("build","demo","site");run("pack","demo","package");
    for(const file of ["site/index.html","site/player.js","site/game/game.json","site/game/_sdk/index.js","site/game/_sdk/LICENSE","package/index.html","package/_sdk/player.js"])assert.ok((await stat(join(cwd,file))).isFile());
    assert.equal(JSON.parse(await readFile(join(cwd,"site/game/game.json"),"utf8")).id,"demo");
    assert.throws(()=>run("build","demo","site"));
    assert.throws(()=>run("build","demo","demo/nested"));
    await symlink(join(cwd,"site"),join(cwd,"demo","escape"));
    assert.throws(()=>run("validate","demo"));
  }finally{await rm(cwd,{recursive:true,force:true});}
});
