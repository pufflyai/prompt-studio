import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { kilnObjects } from "./kiln-data";

// The stage is image content: its clay, floor and lighting colours come from the UI Core showcase scene.
const stage = { background: "#393939", floor: "#3b3b3b" };

/** The floor, its grid, the lights and the three clay shapes with their selection outlines. */
export const createKilnStage = (scene: THREE.Scene) => {
  scene.background = new THREE.Color(stage.background);
  scene.fog = new THREE.FogExp2(stage.background, 0.03);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: stage.floor, roughness: 0.88 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.015;
  floor.receiveShadow = true;
  scene.add(floor);
  // One-unit segments: a renderer may drop a long line that runs behind the camera.
  const segments = (along: "x" | "z", offset: number) =>
    Array.from({ length: 60 }, (_, index) => index - 30).flatMap((start) =>
      along === "x" ? [start, 0, offset, start + 1, 0, offset] : [offset, 0, start, offset, 0, start + 1],
    );
  const addLines = (points: number[], y: number, color: string, opacity: number) => {
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
    lines.position.y = y;
    scene.add(lines);
    return lines;
  };
  const offsets = Array.from({ length: 61 }, (_, index) => index - 30);
  const floorLines = [
    addLines(
      offsets.flatMap((offset) => [...segments("x", offset), ...segments("z", offset)]),
      0.01,
      "#8a8a8a",
      0.35,
    ),
    addLines(segments("x", 0), 0.02, "#d9505f", 0.9),
    addLines(segments("z", 0), 0.02, "#86bd45", 0.9),
  ];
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
  const meshes = kilnObjects.map((object) => {
    const mesh = new THREE.Mesh(
      geometries[object.id],
      new THREE.MeshStandardMaterial({ color: object.color, roughness: 0.39, metalness: 0.1 }),
    );
    mesh.userData.objectId = object.id;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  });
  // The selected object's silhouette: its own shape, pushed outwards and drawn from behind.
  const outlines = meshes.map((mesh) => {
    const shape = mesh.geometry.clone();
    const points = shape.getAttribute("position");
    const normals = shape.getAttribute("normal");
    for (let index = 0; index < points.count; index += 1)
      points.setXYZ(
        index,
        points.getX(index) + normals.getX(index) * 0.03,
        points.getY(index) + normals.getY(index) * 0.03,
        points.getZ(index) + normals.getZ(index) * 0.03,
      );
    const outline = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: "#ffa133", side: THREE.BackSide }));
    mesh.add(outline);
    return outline;
  });
  return {
    meshes,
    outlines,
    dispose() {
      for (const outline of outlines) {
        outline.geometry.dispose();
        outline.material.dispose();
      }
      for (const lines of floorLines) {
        lines.geometry.dispose();
        lines.material.dispose();
      }
      sun.shadow.dispose();
      for (const mesh of [floor, ...meshes]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
};
