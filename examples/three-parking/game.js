import * as THREE from "./vendor/three.module.js";
import {createGameSDK,localeChain,localizedGame} from "./_sdk/index.js";
const manifest=await (await fetch("./game.json")).json(),sdk=createGameSDK({manifest});
const root=document.querySelector("main"),surface=document.querySelector("#scene"),status=document.querySelector("[role=status]"),replay=document.querySelector("button");
const messages={en:["Drive into the green bay and stop. Drag to orbit; pinch or scroll to zoom.","Parked!","Replay","3D graphics unavailable"],es:["Conduce hasta la plaza verde y detente.","¡Aparcado!","Repetir","Gráficos 3D no disponibles"],"zh-Hans":["驶入绿色车位并停车。拖动旋转视角，双指缩放。","停车成功！","再来一局","3D 图形不可用"]};
function createRenderer(){
 const canvas=document.createElement("canvas");
 try{
  const context=canvas.getContext("webgl2",{antialias:true});
  return context?new THREE.WebGLRenderer({canvas,context,antialias:true}):null;
 }catch{
  return null;
 }
}
function localizedHud(){
 document.title=localizedGame(manifest,sdk.locale).title;
 document.documentElement.lang=sdk.locale;
 return localeChain(sdk.locale).map(t=>messages[t]).find(Boolean)??messages.en;
}
const renderer=createRenderer();
if(renderer){
 start(renderer);
}else{
 // Let the host remove its loading overlay even on unsupported devices.
 const unavailable=()=>{status.textContent=localizedHud()[3];};
 unavailable();
 sdk.addEventListener("localechange",unavailable);
}
sdk.ready();

function start(renderer){
 surface.append(renderer.domElement);
 const input=sdk.createInput({root,scene:surface});
 const scene=new THREE.Scene();scene.background=new THREE.Color(0x182b36);
 const camera=new THREE.PerspectiveCamera(48,1,.1,100);
 scene.add(new THREE.HemisphereLight(0xffffff,0x536779,2));
 const light=new THREE.DirectionalLight(0xffffff,2);light.position.set(4,9,5);scene.add(light);
 function box(w,h,d,color,x,y,z,parent=scene){
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color}));mesh.position.set(x,y,z);parent.add(mesh);return mesh;
 }
 box(14,.2,14,0x354750,0,-.1,0);
 box(2.5,.025,4,0x328765,0,.015,-4);
 for(const x of [-3,3])box(2,1,3,0x8298aa,x,.5,-4);
 const car=new THREE.Group();scene.add(car);
 box(1.3,.55,2.3,0x48c9ee,0,.45,0,car);box(1.05,.45,1.1,0x163d58,0,.9,.15,car);
 for(const x of [-.7,.7])for(const z of [-.7,.7])box(.22,.45,.45,0x151b22,x,.25,z,car);
 let yaw,pitch,distance,speed,heading,won,last=0,raf=0;
 function hud(){const m=localizedHud();status.textContent=won?m[1]:m[0];replay.textContent=m[2];replay.hidden=!won;}
 let width,height,pixelRatio,baseYaw,rangeScale;
 function center(){yaw=0;pitch=.8;distance=15;}
 function reset(){car.position.set(0,0,4);heading=0;speed=0;won=false;center();hud();}
 function draw(){
  const w=Math.max(1,surface.clientWidth),h=Math.max(1,surface.clientHeight);
  const ratio=Math.min(2,devicePixelRatio||1);
  if(width!==w||height!==h||pixelRatio!==ratio){
   width=w;height=h;pixelRatio=ratio;
   renderer.setDrawingBufferSize(w,h,ratio);
   camera.aspect=w/h;
   camera.updateProjectionMatrix();
   // Look straight down the lane on narrow displays. Preserve user orbit
   // and zoom offsets across rotation and changes to the host toolbar.
   baseYaw=.65*THREE.MathUtils.smoothstep(camera.aspect,.65,1.2);
   rangeScale=Math.max(1,.68/camera.aspect);
  }
  car.rotation.y=heading;
  const angle=baseYaw+yaw,range=distance*rangeScale;
  camera.position.set(Math.sin(angle)*Math.cos(pitch)*range,Math.sin(pitch)*range,Math.cos(angle)*Math.cos(pitch)*range);
  camera.lookAt(0,0,0);
  renderer.render(scene,camera);
  root.dataset.yaw=String(angle);
  root.dataset.distance=String(range);
  root.dataset.z=String(car.position.z);
 }
 function frame(now){
  const dt=Math.min(.05,(now-(last||now))/1000);last=now;
  const f=input.readFrame(),c=f.camera;
  if(f.actions.action2.pressed)center();else{yaw+=c.rotateDelta.x+c.rotateRate.x*dt;pitch=Math.max(.25,Math.min(1.45,pitch+c.rotateDelta.y+c.rotateRate.y*dt));distance=Math.max(10,Math.min(24,distance*Math.exp(-c.zoomDelta)));}
  if(!won){
  speed=Math.max(-2,Math.min(3,(speed-f.movement.y*5*dt)*Math.exp(-(f.actions.action1.held?9:1.5)*dt)));
  heading-=f.movement.x*speed*dt*.8;
  const x=car.position.x-Math.sin(heading)*speed*dt,z=car.position.z-Math.cos(heading)*speed*dt;
  const blocked=Math.abs(x)>6||Math.abs(z)>5.8||([-3,3].some(p=>Math.abs(x-p)<1.85&&Math.abs(z+4)<2.8));
  if(blocked)speed=0;else{car.position.x=x;car.position.z=z;}
  if(Math.abs(x)<.5&&Math.abs(z+4)<.65&&Math.abs(speed)<.15&&Math.abs(Math.sin(heading))<.15&&!blocked){won=true;speed=0;hud();sdk.reportResult({outcome:"win",score:1});}
  }
  draw();raf=requestAnimationFrame(frame);
 }
 replay.addEventListener("click",()=>{if(sdk.paused)return;root.focus({preventScroll:true});input.cancel();reset();draw();});
 sdk.addEventListener("localechange",hud);
 sdk.addEventListener("pause",()=>{cancelAnimationFrame(raf);root.dataset.paused="true";});
 sdk.addEventListener("resume",()=>{root.dataset.paused="false";last=0;cancelAnimationFrame(raf);raf=requestAnimationFrame(frame);});
 sdk.addEventListener("dispose",()=>{cancelAnimationFrame(raf);scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});renderer.dispose();});
 reset();draw();root.dataset.paused=String(sdk.paused);if(!sdk.paused)raf=requestAnimationFrame(frame);
}
