import {test,expect} from "@playwright/test";
test("car accelerates, brakes and freezes while paused",async({page})=>{
 await page.goto("http://127.0.0.1:4177");
 await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
 const game=page.frameLocator("iframe"),canvas=game.locator("canvas");
 await game.locator("main").focus();
 const speed=async()=>Number(await canvas.getAttribute("data-speed"));
 await page.keyboard.down("ArrowUp");
 await expect.poll(speed).toBeGreaterThan(.08);
 await page.keyboard.down("Space");
 await expect.poll(speed).toBeLessThan(.08);
 await page.keyboard.up("Space");await page.keyboard.up("ArrowUp");
 await page.getByRole("button",{name:"Pause",exact:true}).click();
 const x=await canvas.getAttribute("data-x");
 await page.waitForTimeout(250);
 expect(await canvas.getAttribute("data-x")).toBe(x);
 await page.getByRole("button",{name:"Resume",exact:true}).click();
 await game.locator("main").focus();
 await page.keyboard.down("ArrowUp");
 await expect.poll(async()=>Number(await canvas.getAttribute("data-x"))).toBeGreaterThan(Number(x));
 await page.keyboard.up("ArrowUp");
});
test("physics supports simultaneous steering, throttle and boost",async({page})=>{
 await page.goto("http://127.0.0.1:4177");
 await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
 const result=await page.frameLocator("iframe").locator("canvas").evaluate(async()=>{
 const {stepCar}=await import("./physics.js");
 const run=(boost,brake)=>{const car={x:.5,y:.5,angle:0,speed:0};for(let i=0;i<30;i++)stepCar(car,{movement:{x:.5,y:-1},actions:{action1:{held:brake},action2:{held:boost}}},1/60);return car;};
 return {normal:run(false,false),boost:run(true,false),brake:run(false,true)};
 });
 expect(result.boost.speed).toBeGreaterThan(result.normal.speed);
 expect(result.brake.speed).toBeLessThan(result.normal.speed);
 expect(result.boost.angle).toBeGreaterThan(0);
});
