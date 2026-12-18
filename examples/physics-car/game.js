import {createGameSDK,localeChain,localizedGame} from "./_sdk/index.js";
import {stepCar} from "./physics.js";
const manifest=await (await fetch("./game.json")).json(),sdk=createGameSDK({manifest});
const root=document.querySelector("main"),canvas=document.querySelector("canvas"),ctx=canvas.getContext("2d");
const input=sdk.createInput({root,scene:canvas}),status=document.querySelector("[role=status]"),output=document.querySelector("output"),replay=document.querySelector("button");
const messages={en:["Drive through the gates in order. Up: throttle; Down: reverse; Space: brake; use Boost for extra speed.","Course complete","Replay"],es:["Cruza las puertas en orden. Arriba: acelerar; abajo: marcha atrás.","Circuito completo","Repetir"],"zh-Hans":["依次通过检查点。上：油门，下：倒车。","赛道完成","再来一局"]};
const gates=[{x:.72,y:.5},{x:.72,y:.24},{x:.28,y:.24},{x:.28,y:.5}];
let car,next,won,last=0,raf=0;
function hud(){
 const m=localeChain(sdk.locale).map(t=>messages[t]).find(Boolean)??messages.en;
 document.title=localizedGame(manifest,sdk.locale).title;document.documentElement.lang=sdk.locale;
 status.textContent=won?m[1]:m[0];replay.textContent=m[2];replay.hidden=!won;
 output.textContent=next+" / "+gates.length;
}
function reset(){car={x:.28,y:.5,angle:0,speed:0};next=0;won=false;hud();}
function draw(){
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,devicePixelRatio||1);
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle="#173d36";ctx.fillRect(0,0,w,h);
 const size=Math.min(w,h)*.68,ox=(w-size)/2,oy=(h-size)/2;
 ctx.fillStyle="#26343d";ctx.fillRect(ox,oy,size,size);
 ctx.strokeStyle="#a1b8b4";ctx.strokeRect(ox,oy,size,size);
 for(const [i,g] of gates.entries()){ctx.fillStyle=i<next?"#45d6a0":i===next?"#ffce63":"#81908e";ctx.beginPath();ctx.arc(ox+g.x*size,oy+g.y*size,Math.max(9,size*.045),0,Math.PI*2);ctx.fill();ctx.fillStyle="#15232b";ctx.textAlign="center";ctx.font="bold 12px system-ui";ctx.fillText(String(i+1),ox+g.x*size,oy+g.y*size+4);}
 ctx.save();ctx.translate(ox+car.x*size,oy+car.y*size);ctx.rotate(car.angle);ctx.fillStyle="#66dfff";ctx.fillRect(-12,-7,24,14);ctx.fillStyle="#153c55";ctx.fillRect(1,-5,6,10);ctx.restore();
 canvas.dataset.x=String(car.x);canvas.dataset.y=String(car.y);canvas.dataset.speed=String(car.speed);canvas.dataset.angle=String(car.angle);
}
function frame(now){
 const dt=Math.min(.05,(now-(last||now))/1000);last=now;
 const state=input.readFrame();
 if(!won){stepCar(car,state,dt);const g=gates[next];if(Math.hypot(car.x-g.x,car.y-g.y)<.055){next++;won=next===gates.length;if(won){car.speed=0;sdk.reportResult({outcome:"win",score:next});}hud();}}
 draw();raf=requestAnimationFrame(frame);
}
replay.addEventListener("click",()=>{
 if(sdk.paused) return;
 // Move focus before hiding the Replay button so keyboard input stays in the game.
 root.focus({preventScroll:true});
 input.cancel();
 reset();draw();
});
sdk.addEventListener("localechange",hud);
sdk.addEventListener("pause",()=>{cancelAnimationFrame(raf);root.dataset.paused="true";});
sdk.addEventListener("resume",()=>{root.dataset.paused="false";last=0;cancelAnimationFrame(raf);raf=requestAnimationFrame(frame);});
sdk.addEventListener("dispose",()=>cancelAnimationFrame(raf));
reset();draw();root.dataset.paused=String(sdk.paused);sdk.ready();if(!sdk.paused)raf=requestAnimationFrame(frame);
