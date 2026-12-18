import {test,expect} from "@playwright/test";
test("Three.js parking moves and orbits independently",async({page},info)=>{
 await page.goto("http://127.0.0.1:4178");
 const game=page.frameLocator("iframe"),root=game.locator("main");
 const supported=await root.evaluate(()=>!!document.createElement("canvas").getContext("webgl2"));
 test.skip(!supported,"Browser has no WebGL 2 context");
 await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
 await expect(game.locator("canvas")).toHaveCount(1);
 await root.focus();await page.keyboard.down("ArrowUp");
 await expect.poll(async()=>Number(await root.getAttribute("data-z"))).toBeLessThan(3.8);
 await page.keyboard.up("ArrowUp");
 const yaw=Number(await root.getAttribute("data-yaw"));
 const r=await game.locator("#scene").boundingBox();
 await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2+45,r.y+r.height/2,{steps:5});await page.mouse.up();
 await expect.poll(async()=>Math.abs(Number(await root.getAttribute("data-yaw"))-yaw)).toBeGreaterThan(.01);
 await page.getByRole("button",{name:"Pause",exact:true}).click();
 await expect(root).toHaveAttribute("data-paused","true");
 const z=await root.getAttribute("data-z");await page.waitForTimeout(200);expect(await root.getAttribute("data-z")).toBe(z);
});
