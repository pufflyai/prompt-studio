import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type Vec = [number, number, number];
export interface SceneObject {
  name: string;
  color: string;
  position: Vec;
  keys: { frame: number; position: Vec }[];
}
export const objects: SceneObject[] = [
  { name: "Cube", color: "#e5bc9b", position: [-1.6, 1, 0], keys: [] },
  {
    name: "Sphere",
    color: "#94acbd",
    position: [1.2, 0.93, 0.6],
    keys: [
      { frame: 60, position: [1.2, 1.9, 0.6] },
      { frame: 120, position: [1.2, 0.93, 0.6] },
    ],
  },
  { name: "Ring", color: "#d58157", position: [0.3, 1.92, -1.7], keys: [] },
];
export const poseAt = (object: SceneObject, frame: number): Vec => {
  const keys = [{ frame: 1, position: object.position }, ...object.keys];
  const next = keys.findIndex((k) => k.frame > frame);
  if (next < 0) return keys[keys.length - 1].position;
  const before = keys[next - 1],
    after = keys[next];
  const t = (frame - before.frame) / (after.frame - before.frame);
  return before.position.map((v, i) => v + (after.position[i] - v) * t) as Vec;
};

export const renderStage = (canvas: HTMLCanvasElement, onSelect: (name: string) => void) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#363c43");
  scene.fog = new THREE.FogExp2("#363c43", 0.039);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(6.5, 5.1, 8.5);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 1.1, 0);
  orbit.minDistance = 5;
  orbit.maxDistance = 23;
  orbit.maxPolarAngle = Math.PI / 2 - 0.035;
  orbit.update();
  orbit.saveState();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: "#414852", roughness: 0.88 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.015;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(60, 60, "#7b8490", "#5a626b");
  grid.material.transparent = true;
  grid.material.opacity = 0.52;
  scene.add(grid);
  const ambient = new THREE.HemisphereLight("#ffeddb", "#9dabca", 2.0);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight("#fff1da", 3.1);
  sun.position.set(-4, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.025;
  scene.add(sun);
  const rim = new THREE.DirectionalLight("#adcfff", 2);
  rim.position.set(4, 3, -4);
  scene.add(rim);
  const geometries = [
    new RoundedBoxGeometry(1.9, 2, 1.85, 4, 0.12),
    new THREE.SphereGeometry(0.93, 48, 32),
    new THREE.TorusGeometry(1.15, 0.35, 32, 72),
  ];
  const meshes = objects.map((o, i) => {
    const mesh = new THREE.Mesh(
      geometries[i],
      new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.39, metalness: 0.1 }),
    );
    mesh.name = o.name;
    mesh.position.set(...o.position);
    mesh.rotation.y = i === 0 ? -0.3 : 0.25;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  });
  const outline = new THREE.BoxHelper(meshes[0], "#ffc895");
  scene.add(outline);
  const draw = () => renderer.render(scene, camera);
  const observer = new ResizeObserver(() => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    draw();
  });
  observer.observe(canvas);
  orbit.addEventListener("change", draw);
  let start = [0, 0];
  const down = (e: PointerEvent) => {
    start = [e.clientX, e.clientY];
  };
  const up = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) return;
    const r = canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      camera,
    );
    const hit = ray.intersectObjects(meshes)[0];
    if (hit) onSelect(hit.object.name);
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointerup", up);
  return {
    sync: (items: SceneObject[], frame: number, selected: string, wire: boolean) => {
      meshes.forEach((mesh, i) => {
        mesh.position.set(...poseAt(items[i], frame));
        const { color } = items[i];
        mesh.material.color.set(color.slice(0, 7));
        const alpha = color.slice(7, 9);
        mesh.material.opacity = alpha ? parseInt(alpha, 16) / 255 : 1;
        mesh.material.transparent = mesh.material.opacity < 1;
        mesh.material.wireframe = wire;
      });
      outline.setFromObject(meshes.find((m) => m.name === selected)!);
      draw();
    },
    reset: () => orbit.reset(),
    dispose: () => {
      observer.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
      orbit.dispose();
      outline.dispose();
      grid.dispose();
      sun.shadow.dispose();
      for (const mesh of [floor, ...meshes]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      renderer.dispose();
    },
  };
};
