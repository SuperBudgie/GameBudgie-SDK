import {test,expect} from "@playwright/test";

async function setup(page,info){
  await page.goto("http://127.0.0.1:4176");
  await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
  const game=page.frameLocator("iframe");
  const units=game.locator(".unit"),pads=game.locator(".pad");
  async function tap(el,offsetY=0){
    const r=await el.boundingBox();
    const x=r.x+r.width/2,y=r.y+r.height/2+offsetY;
    if(info.project.use.hasTouch) await page.touchscreen.tap(x,y);
    else await page.mouse.click(x,y);
  }
  await expect(units).toHaveCount(2);
  return {game,units,pads,tap};
}

test("panning preserves selection and orders use transformed coordinates",async({page},info)=>{
  const {game,units,pads,tap}=await setup(page,info);
  await tap(units.first());
  await expect(units.first()).toHaveClass(/selected/);
  const scene=await game.locator("#scene").boundingBox();
  const x=scene.x+scene.width/2,y=scene.y+scene.height/2;
  const before=(await pads.first().boundingBox()).x;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+32,y,{steps:5});
  await page.mouse.up();
  await expect.poll(async()=>(await pads.first().boundingBox()).x).toBeGreaterThan(before+20);
  await expect(units.first()).toHaveClass(/selected/);
  await expect(game.locator(".marker:visible")).toHaveCount(0);
  await tap(pads.first());
  await expect(units.first()).not.toHaveClass(/selected/);
  await tap(units.last());
  await tap(pads.last());
  await expect(game.locator(".online")).toHaveCount(2,{timeout:10000});
  await expect(game.locator("output")).toHaveText("2 / 2");
  await game.getByRole("button",{name:"Replay"}).click();
  await expect(game.locator("output")).toHaveText("0 / 2");
  await expect(game.locator(".online")).toHaveCount(0);
});

test("overlapping pad targets accept only the nearer pad",async({page},info)=>{
  await page.setViewportSize({width:568,height:300});
  const {units,pads,tap}=await setup(page,info);
  await tap(units.first());
  // Both taps are within both hit radii, on opposite sides of the midpoint.
  await tap(pads.last(),-26);
  await expect(units.first()).toHaveClass(/selected/);
  await tap(pads.first(),26);
  await expect(pads.first()).toHaveClass(/online/);
  await tap(units.last());
  await tap(pads.last(),-26);
  await expect(pads.last()).toHaveClass(/online/);
});

test("victory clears a drone selected during the final order",async({page},info)=>{
  const {game,units,pads,tap}=await setup(page,info);
  await tap(units.first());
  await tap(pads.first());
  await expect(pads.first()).toHaveClass(/online/,{timeout:10000});
  await tap(units.last());
  await tap(pads.last());
  await tap(units.first());
  await expect(units.first()).toHaveClass(/selected/);
  await expect(game.locator("output")).toHaveText("2 / 2",{timeout:10000});
  await expect(game.locator(".selected")).toHaveCount(0);
});
