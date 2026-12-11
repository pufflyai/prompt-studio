import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { type ExampleHost, pageSelection } from "../view-context";
import { createFrameRenderer } from "./frame-renderer";
import { kilnObjects } from "./kiln-data";
import { kilnPositionAt } from "./kiln-position";
import { kilnObjectState, kilnStore } from "./kiln-state";

// The stage is image content: its clay, floor and lighting colours come from the UI Core showcase scene.
const stage = { background: "#363c43", floor: "#414852", gridMajor: "#7b8490", gridMinor: "#5a626b" };

export const createKilnScene = (canvas: HTMLCanvasElement, host: ExampleHost) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(stage.background);
  scene.fog = new THREE.FogExp2(stage.background, 0.039);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(6.5, 5.1, 8.5);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.1, 0);
  controls.minDistance = 5;
  controls.maxDistance = 23;
  controls.maxPolarAngle = Math.PI / 2 - 0.035;
  controls.update();
  controls.saveState();
  controls.listenToKeyEvents(canvas);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: stage.floor, roughness: 0.88 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.015;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(60, 60, stage.gridMajor, stage.gridMinor);
  grid.material.transparent = true;
  grid.material.opacity = 0.52;
  scene.add(grid);
  scene.add(new THREE.HemisphereLight("#ffeddb", "#9dabca", 2));
  const sun = new THREE.DirectionalLight("#fff1da", 3.1);
  sun.position.set(-4, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.025;
  scene.add(sun);
  const rim = new THREE.DirectionalLight("#adcfff", 2);
  rim.position.set(4, 3, -4);
  scene.add(rim);

  const geometries: Record<string, THREE.BufferGeometry> = {
    cube: new RoundedBoxGeometry(1.9, 2, 1.85, 4, 0.12),
    sphere: new THREE.SphereGeometry(0.93, 48, 32),
    ring: new THREE.TorusGeometry(1.15, 0.35, 32, 72),
  };
  const meshes = kilnObjects.map((object, index) => {
    const mesh = new THREE.Mesh(
      geometries[object.id],
      new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.39, metalness: 0.1 }),
    );
    mesh.userData.objectId = object.id;
    mesh.rotation.y = index === 0 ? -0.3 : 0.25;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  });
  const outline = new THREE.BoxHelper(meshes[0], "#ffc895");
  scene.add(outline);

  // Editing snapshots, selection and resize can arrive together. Draw their latest state once per paint.
  const frameRenderer = createFrameRenderer(() => renderer.render(scene, camera));
  const render = frameRenderer.render;
  let visualState: string | undefined;
  const sync = () => {
    const state = kilnStore.getState();
    const selectedId = pageSelection(host) ?? kilnObjects[0].id;
    const nextVisualState = JSON.stringify([state.frame, state.objects, selectedId]);
    // Editing snapshots and page notifications also report changes that do not affect the scene.
    if (nextVisualState === visualState) return;
    visualState = nextVisualState;
    for (const mesh of meshes) {
      const object = kilnObjectState(state, mesh.userData.objectId);
      mesh.position.fromArray(kilnPositionAt(object, state.frame));
      mesh.material.color.set(object.color);
    }
    outline.setFromObject(meshes.find((mesh) => mesh.userData.objectId === selectedId) ?? meshes[0]);
    render();
  };
  const resize = () => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener("change", render);
  const unsubscribe = kilnStore.subscribe(sync);
  const pageListener = host.page.subscribe(sync);

  const pointerStart = new THREE.Vector2();
  const pointerDown = (event: PointerEvent) => pointerStart.set(event.clientX, event.clientY);
  const select = (event: PointerEvent) => {
    if (event.button !== 0 || pointerStart.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 4) return;
    const rect = canvas.getBoundingClientRect();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const hit = raycaster.intersectObjects(meshes)[0];
    if (hit) void host.page.updateParams({ selection: hit.object.userData.objectId });
  };
  canvas.addEventListener("pointerdown", pointerDown);
  canvas.addEventListener("pointerup", select);
  sync();
  resize();

  return {
    resetView: () => controls.reset(),
    setWireframe: (wireframe: boolean) => {
      for (const mesh of meshes) mesh.material.wireframe = wireframe;
      render();
    },
    dispose: () => {
      frameRenderer.dispose();
      observer.disconnect();
      unsubscribe();
      pageListener();
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointerup", select);
      controls.dispose();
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
