import {test,expect} from "@playwright/test";

test("sticks and scene recover when capture fails and release lands elsewhere",async({page})=>{
  await page.goto("http://127.0.0.1:4173");
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  const result=await page.evaluate(async()=>{
    const {createGameInput}=await import("./game/_sdk/input/index.js");
    const root=document.createElement("div"),scene=document.createElement("div");
    root.style.cssText="position:fixed;inset:0;z-index:100";
    root.append(scene);
    document.body.append(root);
    const input=createGameInput({root,scene,controls:"always",config:{
      movement:"joystick",actions:["Jump"],camera:{type:"orbit",showJoystick:true}
    }});
    try {
      const shadow=root.lastElementChild.shadowRoot;
      const move=shadow.querySelector(".move"),cam=shadow.querySelector(".cam");
      const jump=shadow.querySelector("button");
      for(const el of [scene,move,cam,jump]){
        el.setPointerCapture=()=>{throw new DOMException("Capture unavailable","NotFoundError");};
      }
      const emit=(target,type,pointerId,x=20)=>{
        const rect=target.getBoundingClientRect();
        target.dispatchEvent(new PointerEvent(type,{pointerId,pointerType:"touch",
          clientX:rect.left+(target!==scene && rect.width ? rect.width*.85 : x),clientY:rect.top+rect.height/2,
          bubbles:true,composed:true,cancelable:true}));
      };
      emit(move,"pointerdown",1);
      emit(cam,"pointerdown",2);
      emit(jump,"pointerdown",3);
      const active=input.readFrame();
      emit(root,"pointerup",1);
      const partial=input.readFrame();
      emit(root,"pointercancel",2);
      emit(root,"pointercancel",3);
      const stopped=input.readFrame();
      let taps=0;
      input.addEventListener("tap",()=>taps++);
      emit(scene,"pointerdown",4);
      emit(root,"pointerup",4);
      emit(scene,"pointermove",4,80);
      const stray=input.readFrame();
      emit(scene,"pointerdown",5);
      input.camera.setEnabled(false);
      input.camera.setEnabled(true);
      emit(scene,"pointermove",5,80);
      const locked=input.readFrame();
      // The previous release was missed. A fresh press can reuse the ID.
      emit(scene,"pointerdown",5);
      emit(scene,"pointermove",5,80);
      const fresh=input.readFrame();
      return {active,partial,stopped,stray,locked,fresh,taps};
    } finally {input.dispose();root.remove();}
  });
  expect(errors).toEqual([]);
  expect(result.active.movement.x).toBeGreaterThan(0);
  expect(result.active.actions.action1.held).toBe(true);
  expect(result.active.camera.rotateRate.x).toBeGreaterThan(0);
  expect(result.partial.movement.x).toBe(0);
  expect(result.partial.camera.rotateRate.x).toBeGreaterThan(0);
  expect(result.partial.actions.action1.held).toBe(true);
  expect(result.stopped.camera.rotateRate.x).toBe(0);
  expect(result.stopped.edges).toEqual([{id:"action1",type:"cancelled"}]);
  expect(result.stray.camera.rotateDelta.x).toBe(0);
  expect(result.locked.camera.rotateDelta.x).toBe(0);
  expect(result.fresh.camera.rotateDelta.x).toBeGreaterThan(0);
  expect(result.taps).toBe(0);
});
