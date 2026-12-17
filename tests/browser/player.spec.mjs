import {test,expect} from "@playwright/test";
test("player handshake, volume, pause and restart",async({page})=>{
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.goto("http://127.0.0.1:4173");
  await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
  await page.getByRole("button",{name:"Mute",exact:true}).click();
  await expect(page.getByRole("button",{name:"Unmute",exact:true})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Pause",exact:true}).click();
  await expect(page.getByRole("button",{name:"Resume",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Resume",exact:true}).click();
  await page.getByRole("button",{name:"Restart",exact:true}).click();
  await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
  await expect(page.getByRole("button",{name:"Unmute",exact:true})).toBeVisible();
  expect(errors).toEqual([]);
});
test("mobile actions use labels and camera stick is optional",async({page},info)=>{
  await page.goto("http://127.0.0.1:4174");
  await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeEnabled();
  const game=page.frameLocator("iframe");
  const camera=game.locator(".cam");
  await expect(camera).toBeHidden();
  await page.getByRole("button",{name:"Camera joystick",exact:true}).click();
  await expect(page.getByRole("button",{name:"Camera joystick",exact:true})).toHaveAttribute("aria-pressed","true");
  if(info.project.name==="mobile-chromium"){
    await expect(camera).toBeVisible();
    await expect(game.getByRole("button",{name:"Lock",exact:true})).toBeVisible();
    await expect(game.locator("[data-action]")).toHaveCount(4);
  }
  await page.getByRole("button",{name:"Camera joystick",exact:true}).click();
  await expect(camera).toBeHidden();
});
test("locale follows browser preferences and falls back",async({browser})=>{
  const context=await browser.newContext({locale:"es-MX"});
  const page=await context.newPage();
  try{
    await page.goto("http://127.0.0.1:4173");
    await expect(page.getByRole("button",{name:"Pausar",exact:true})).toBeEnabled();
    await expect(page.getByText("Recolector de estrellas",{exact:true})).toBeVisible();
  }finally{await context.close();}
});
