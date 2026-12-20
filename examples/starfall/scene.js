import * as T from "./vendor/three.module.js";
import { stars, beacon, distance } from "./world.js";

/**
 * Allocate the island renderer and its shared resources.
 *
 * @param canvas - Display surface for the WebGL scene.
 * @returns Drawing and disposal methods, or null if graphics are unavailable.
 */
export function createScene(canvas) {
  let renderer;
  try {
    const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
    if (!context) return null;
    renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  } catch {
    // Some browsers throw instead of returning null when WebGL is blocked.
    return null;
  }
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(52, 1, 0.1, 110);
  scene.background = new T.Color(0xffe4af);
  scene.fog = new T.FogExp2(0xffeed0, 0.026);
  scene.add(new T.HemisphereLight(0xfffaff, 0xc0bcfa, 1.65));
  const sun = new T.DirectionalLight(0xffedc3, 2.1);
  sun.position.set(-8, 14, 6);
  scene.add(sun);
  const materials = new Map(),
    geometries = new Map();
  function group(parent, x, y, z) {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }
  function mesh(parent, geometry, color, x, y, z) {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color, flatShading: true }));
    const obj = new T.Mesh(geometry, materials.get(color));
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  function shape(Type, ...args) {
    const key = Type.name + args.join(",");
    if (!geometries.has(key)) geometries.set(key, new Type(...args));
    return geometries.get(key);
  }
  function tube(parent, color, x, y, z, top, bottom, height, n = 12) {
    return mesh(parent, shape(T.CylinderGeometry, top, bottom, height, n), color, x, y, z);
  }
  function oval(parent, color, x, y, z, w, h, d) {
    const obj = mesh(parent, shape(T.SphereGeometry, 1, 16, 12), color, x, y, z);
    obj.scale.set(w, h, d);
    return obj;
  }
  function block(parent, color, x, y, z, w, h, d) {
    const obj = mesh(parent, shape(T.BoxGeometry, 1, 1, 1), color, x, y, z);
    obj.scale.set(w, h, d);
    return obj;
  }
  const navy = 0x153251,
    cream = 0xfff3cf,
    red = 0xe74b39,
    gold = 0xffb424;
  const shadow = 0x529c69;
  // The shoreline and surrounding islands sit outside the playable disc.
  tube(scene, 0x138eac, 0, -1.4, 0, 95, 95, 0.1, 64);
  tube(scene, 0x6bddd5, 0, -1.34, 0, 12.8, 12.8, 0.1, 36);
  tube(scene, 0xffdb94, 0, -0.92, 0, 10.2, 11.6, 1.1, 36);
  tube(scene, 0x83cf71, 0, -0.23, 0, 9.55, 10.2, 0.46, 36);
  function pine(parent, x, z, h) {
    const tree = group(parent, x, 0, z);
    tube(tree, 0x784331, 0, 0.45, 0, 0.12, 0.16, 0.9, 7);
    for (let i = 0; i < 3; i++)
      tube(tree, [0x146657, 0x21825e, 0x45ab67][i], 0, 1 + i * 0.52, 0, 0, 0.86 - i * 0.14, 1.42, 8);
    tree.scale.setScalar(h);
    return tree;
  }
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4,
      d = 22 + (i % 5) * 5;
    const isle = group(scene, Math.sin(a) * d, (i % 4) * 0.45, Math.cos(a) * d);
    tube(isle, 0x477679, 0, -2, 0, 2.1, 4, 4, 9);
    tube(isle, 0x71bb67, 0, 0, 0, 2, 2.2, 0.35, 9);
    pine(isle, -0.6, 0, 1 + (i % 3) * 0.4);
    pine(isle, 0.8, 0.5, 0.7);
  }
  for (let i = 0; i < 8; i++) {
    const cloud = group(scene, Math.sin(i * 2.4) * 36, 5 + (i % 3) * 2, Math.cos(i * 2.4) * 36);
    for (let j = -1; j <= 1; j++) oval(cloud, 0xfff9ea, j * 2, 0, 0, 2.4, j === 0 ? 1.35 : 0.8, 1.7);
  }
  const trees = [];
  for (let i = 0; i < 22; i++) {
    const a = (i * Math.PI) / 11,
      x = Math.sin(a) * 9.8,
      z = Math.cos(a) * 9.8;
    if (Math.abs(x) < 2.3) continue;
    trees.push(pine(scene, x, z, 0.68 + ((i * 7) % 5) * 0.17));
  }
  const meadow = group(scene, 0, 0, 0);
  for (let i = 0; i < 100; i++) {
    const a = i * 2.4,
      r = 3.4 + ((i * 17) % 55) / 10,
      x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    if (Math.abs(x) < 2.6) continue;
    const tuft = group(meadow, x, 0, z);
    oval(tuft, shadow, 0.06, 0.009, 0, 0.22, 0.012, 0.13);
    for (const sign of [-1, 1])
      tube(tuft, 0x419b51, sign * 0.06, 0.12, 0, 0, 0.075, 0.32, 4).rotation.z = -sign * 0.4;
    if (i % 3 === 0) oval(tuft, i % 2 ? cream : gold, 0, 0.28, 0, 0.11, 0.09, 0.11);
  }
  // Batch stationary flowers and grass by material and geometry.
  const batches = new Map();
  meadow.updateMatrixWorld();
  meadow.traverse((obj) => {
    if (!obj.isMesh) return;
    const key = obj.geometry.id + ":" + obj.material.id;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(obj);
  });
  for (const items of batches.values()) {
    const batch = new T.InstancedMesh(items[0].geometry, items[0].material, items.length);
    items.forEach((obj, i) => batch.setMatrixAt(i, obj.matrixWorld));
    scene.add(batch);
  }
  scene.remove(meadow);
  for (let i = 0; i < 22; i++) {
    const z = 5.6 - i * 0.55;
    const stone = tube(
      scene,
      i % 3 ? 0xd7cc87 : 0xe9d796,
      -1.5 * Math.sin((z + 1) * 0.55) + ((i % 2) - 0.5) * 0.55,
      0.006,
      z,
      0.52,
      0.52,
      0.015,
      8,
    );
    stone.scale.z = 0.66;
    stone.rotation.y = i * 0.43;
  }
  const tower = group(scene, beacon.x, 0, beacon.z);
  tube(tower, navy, 0, 0.16, 0, 1.1, 1.25, 0.32);
  for (let i = 0; i < 4; i++)
    tube(tower, i % 2 ? red : cream, 0, 0.72 + i * 0.8, 0, 0.91 - i * 0.09, 1 - i * 0.09, 0.8);
  block(tower, navy, 0, 0.78, 0.92, 0.56, 0.96, 0.15);
  oval(tower, gold, 0.16, 0.75, 1.02, 0.055, 0.055, 0.055);
  tube(tower, navy, 0, 3.6, 0, 0.98, 0.9, 0.2);
  const lamp = tube(tower, 0x70cde0, 0, 4.13, 0, 0.6, 0.6, 0.95);
  for (const x of [-0.45, 0.45]) for (const z of [-0.45, 0.45]) block(tower, navy, x, 4.14, z, 0.09, 1, 0.09);
  tube(tower, red, 0, 4.96, 0, 0.12, 1, 0.78);
  oval(tower, gold, 0, 5.42, 0, 0.15, 0.15, 0.15);
  const light = new T.PointLight(0xffba42, 0, 8);
  light.position.set(0, 3.6, 1.4);
  tower.add(light);
  const outline = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5,
      r = i % 2 ? 0.21 : 0.46;
    outline[i ? "lineTo" : "moveTo"](Math.sin(a) * r, Math.cos(a) * r);
  }
  outline.closePath();
  const starGeometry = new T.ExtrudeGeometry(outline, {
    depth: 0.1,
    bevelThickness: 0.05,
    bevelSize: 0.045,
    bevelSegments: 1,
  });
  starGeometry.center();
  const tokens = stars.map((p) => {
    const token = mesh(scene, starGeometry, 0xffbd00, p.x, 0, p.z);
    token.material.emissive.setHex(0xff8500);
    token.material.emissiveIntensity = 0.6;
    const ring = mesh(scene, shape(T.TorusGeometry, 0.61, 0.045, 6, 32), cream, p.x, 0.05, p.z);
    ring.rotation.x = Math.PI / 2;
    return { p, token, ring };
  });
  // A little puffin courier with a scarf, flippers and alternating feet.
  const bird = group(scene, 0, 0, 0),
    body = group(bird, 0, 0, 0);
  const shade = oval(scene, shadow, 0, 0.023, 0, 0.47, 0.015, 0.36);
  oval(body, navy, 0, 0.57, 0, 0.4, 0.5, 0.34);
  oval(body, cream, 0, 0.57, -0.14, 0.35, 0.44, 0.25);
  oval(body, navy, 0, 1.08, 0, 0.45, 0.41, 0.39);
  oval(body, red, 0, 0.84, 0, 0.46, 0.115, 0.41);
  const tail = block(body, red, 0.21, 0.73, 0.44, 0.18, 0.08, 0.48);
  const feet = [],
    wings = [];
  for (const sign of [-1, 1]) {
    oval(body, cream, sign * 0.155, 1.08, -0.26, 0.215, 0.24, 0.15);
    oval(body, navy, sign * 0.17, 1.13, -0.402, 0.044, 0.062, 0.032);
    feet.push(oval(bird, gold, sign * 0.18, 0.105, -0.075, 0.155, 0.1, 0.24));
    wings.push(oval(body, navy, sign * 0.385, 0.55, 0, 0.11, 0.29, 0.15));
  }
  oval(body, 0xff8126, 0, 1.02, -0.42, 0.13, 0.09, 0.15);
  const target = new T.Vector3(),
    projected = new T.Vector3(),
    offset = new T.Vector3();
  const obstacles = [...trees, tower];
  let width, height, dpr;
  function draw(s, moving) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      ratio = Math.min(devicePixelRatio, 1.75);
    if (!w || !h) return;
    if (width !== w || height !== h || dpr !== ratio) {
      width = w;
      height = h;
      dpr = ratio;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    bird.position.set(s.x, s.y, s.z);
    bird.rotation.y = s.facing;
    shade.position.set(s.x, 0.023, s.z);
    const walk = moving && !s.y ? Math.sin(s.stride) : 0;
    body.position.y = 0.055 * Math.abs(walk) + Math.sin(s.time * 3) * 0.012;
    tail.rotation.x = 0.28 + 0.17 * Math.sin(s.time * 6);
    feet.forEach((foot, i) => {
      const step = i ? walk : -walk;
      foot.position.z = -0.075 + 0.14 * step;
      foot.position.y = 0.105 + Math.max(0, step) * 0.13;
      wings[i].rotation.z = (i ? 1 : -1) * (s.y ? 1.35 : 0.22 + 0.08 * walk);
    });
    target.set(s.x, 1.6 + s.y * 0.42, s.z);
    offset.set(Math.sin(s.yaw) * Math.cos(s.pitch), Math.sin(s.pitch), Math.cos(s.yaw) * Math.cos(s.pitch));
    camera.position.copy(target).addScaledVector(offset, s.range);
    if (s.won) {
      target.set(0, 2, beacon.z);
      camera.position.set(4, 3, beacon.z + 9);
    }
    camera.lookAt(target);
    // Hide scenery between the player and the camera.
    for (const obj of obstacles) {
      const dx = obj.position.x - s.x,
        dz = obj.position.z - s.z;
      const along = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
      const across = Math.abs(dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw));
      obj.visible =
        s.won ||
        along < 0 ||
        along > s.range * Math.cos(s.pitch) + 1 ||
        across > (obj === tower ? 1.2 : 0.95);
    }
    lamp.material.emissive.setHex(s.won ? 0xffd569 : 0);
    light.intensity = s.won ? 20 : 0;
    let nearest;
    for (const { p, token, ring } of tokens) {
      token.visible = ring.visible = !s.collected.has(p);
      if (!token.visible) continue;
      token.position.y = (p.high ? 2.12 : 0.88) + 0.12 * Math.sin(s.time * 3 + p.z);
      token.rotation.y = s.yaw + 0.55 * Math.sin(s.time * 2);
      if (!nearest || distance(s, p) < distance(s, nearest)) nearest = p;
    }
    renderer.render(scene, camera);
    const goal = nearest ?? beacon;
    projected.set(goal.x, goal.high ? 2.1 : 1, goal.z).project(camera);
    if (Math.abs(projected.x) < 0.88 && Math.abs(projected.y) < 0.82 && projected.z < 1 && projected.z > -1)
      return;
    return Math.atan2(goal.x - s.x, s.z - goal.z) + s.yaw;
  }
  return {
    draw,
    dispose() {
      const resources = new Set();
      // Meshes share geometry and materials. Dispose each resource only once.
      scene.traverse((obj) => {
        if (obj.isInstancedMesh) obj.dispose();
        if (obj.isMesh) {
          resources.add(obj.geometry);
          resources.add(obj.material);
        }
      });
      resources.forEach((resource) => resource.dispose());
      renderer.dispose();
    },
  };
}
