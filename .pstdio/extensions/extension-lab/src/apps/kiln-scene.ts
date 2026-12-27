import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { ViewHelper } from "three/addons/helpers/ViewHelper.js";
import { type ExampleHost, pageSelection } from "../view-context";
import { createFrameRenderer } from "./frame-renderer";
import type { KilnVector } from "./kiln-data";
import { type KilnState, keyKilnPosition, kilnObjectState, selectedKilnObject, withKilnObject } from "./kiln-edits";
import { kilnPositionAt } from "./kiln-position";
import { createKilnStage } from "./kiln-stage";
import { kilnStore } from "./kiln-state";

export type KilnTool = "select" | "translate" | "rotate" | "scale";

export const createKilnScene = (canvas: HTMLCanvasElement, host: ExampleHost) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 100);
  camera.position.set(5.6, 4.1, 7.4);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.1, 0);
  controls.minDistance = 5;
  controls.maxDistance = 23;
  controls.maxPolarAngle = Math.PI / 2 - 0.035;
  controls.update();
  controls.saveState();
  controls.listenToKeyEvents(canvas);

  const { meshes, outlines, dispose: disposeStage } = createKilnStage(scene);

  // Editing snapshots, selection and resize can arrive together. Draw their latest state once per paint.
  const transform = new TransformControls(camera, canvas);
  transform.size = 0.9;
  const handles = transform.getHelper();
  scene.add(handles);
  const axes = new ViewHelper(camera, canvas);
  axes.setLabels("X", "Y", "Z");
  // Below the button that floats in this corner.
  axes.location = { ...axes.location, top: 48, right: 0 };
  const clock = new THREE.Timer();
  const frameRenderer = createFrameRenderer(() => {
    clock.update();
    if (axes.animating) {
      axes.update(Math.min(clock.getDelta(), 0.05));
      controls.update();
      render();
    }
    renderer.autoClear = true;
    renderer.render(scene, camera);
    renderer.autoClear = false;
    axes.render(renderer);
  });
  const render = frameRenderer.render;
  let visualState: string | undefined;
  const sync = () => {
    const state = kilnStore.getState();
    // The pointer owns the object until it lets go.
    if (transform.dragging) return;
    const selectedId = selectedKilnObject(pageSelection(host)).id;
    const nextVisualState = JSON.stringify([state.frame, state.objects, selectedId]);
    // Editing snapshots and page notifications also report changes that do not affect the scene.
    if (nextVisualState === visualState) return;
    visualState = nextVisualState;
    for (const mesh of meshes) {
      const object = kilnObjectState(state, mesh.userData.objectId);
      mesh.position.fromArray(kilnPositionAt(object, state.frame));
      mesh.rotation.set(...(object.rotation.map(THREE.MathUtils.degToRad) as KilnVector));
      mesh.scale.fromArray(object.scale);
      mesh.material.color.set(object.color);
      mesh.material.roughness = object.roughness;
      mesh.material.metalness = object.metalness;
    }
    const chosen = meshes.find((mesh) => mesh.userData.objectId === selectedId) ?? meshes[0];
    for (const outline of outlines) outline.visible = outline.parent === chosen;
    transform.attach(chosen);
    render();
  };
  const round = (value: number) => Number(value.toFixed(3));
  /** Moving keys the current frame, like the Location fields do. */
  const dragged = (state: KilnState): KilnState => {
    const mesh = transform.object as (typeof meshes)[number];
    const id: string = mesh.userData.objectId;
    const rotation = mesh.rotation.toArray().slice(0, 3) as KilnVector;
    if (transform.mode === "translate")
      return keyKilnPosition(state, id, kilnStore.getState().frame, mesh.position.toArray().map(round) as KilnVector);
    if (transform.mode === "scale")
      return withKilnObject(state, id, { scale: mesh.scale.toArray().map(round) as KilnVector });
    return withKilnObject(state, id, {
      rotation: rotation.map((angle) => round(THREE.MathUtils.radToDeg(angle))) as KilnVector,
    });
  };
  const drag = () => {
    if (transform.dragging) kilnStore.preview(dragged);
  };
  /** A finished drag is one edit. */
  const commit = () => {
    if (!transform.object) return;
    kilnStore.setState(dragged);
    visualState = undefined;
    sync();
  };
  const holdCamera = ({ value }: { value: unknown }) => {
    controls.enabled = !value;
  };
  transform.addEventListener("change", render);
  transform.addEventListener("dragging-changed", holdCamera);
  transform.addEventListener("objectChange", drag);
  transform.addEventListener("mouseUp", commit);
  const resize = () => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    frameRenderer.renderNow();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener("change", render);
  const unsubscribe = kilnStore.subscribe(sync);
  const pageListener = host.page.subscribe(sync);

  const pointerStart = new THREE.Vector2();
  const pointerDown = (event: PointerEvent) => pointerStart.set(event.clientX, event.clientY);
  const select = (event: PointerEvent) => {
    if (axes.handleClick(event)) return render();
    // A handle under the pointer was used, not the object behind it.
    if (transform.axis && handles.visible) return;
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
    setTool(tool: KilnTool) {
      transform.enabled = tool !== "select";
      handles.visible = transform.enabled;
      if (tool !== "select") transform.setMode(tool);
      render();
    },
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
      transform.dispose();
      axes.dispose();
      disposeStage();
      renderer.dispose();
    },
  };
};
