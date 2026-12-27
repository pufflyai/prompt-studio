import * as THREE from "three";
import { cloudNoise, seededRandom } from "./noise";

const radians = Math.PI / 180;
const wallHeight = 2.4;
const domeRadius = 3.6;
const slitHalfWidth = 0.72;

/** Cuts the opening out of the dome: a strip of constant width, from just above the wall to well past the top. */
const withSlit = (material: THREE.MeshStandardMaterial) => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 spot;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nspot = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 spot;")
      .replace(
        "void main() {",
        `void main() {\nif (abs(spot.x) < ${slitHalfWidth} && spot.z < 2.3 && spot.y > 0.35) discard;`,
      );
  };
  return material;
};

/** An arc over the dome beside the slit, from the front edge to well past the top. */
const slitRail = (x: number) => {
  const radius = Math.sqrt((domeRadius + 0.04) ** 2 - x * x);
  const points = Array.from({ length: 25 }, (_, index) => {
    const angle = (5 + (index / 24) * 124) * radians;
    return new THREE.Vector3(x, Math.sin(angle) * radius, -Math.cos(angle) * radius);
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.075, 8);
};

/** The joints between the dome's panels. They stop at the slit. */
const domeSeams = () => {
  const radius = domeRadius + 0.012;
  const point = (turn: number, rise: number) =>
    new THREE.Vector3(
      Math.cos(turn) * Math.cos(rise) * radius,
      Math.sin(rise) * radius,
      Math.sin(turn) * Math.cos(rise) * radius,
    );
  const [around, up] = [24, 5];
  const step = (Math.PI * 2) / (around * 6);
  const segments = [
    ...Array.from({ length: around * 20 }, (_, index) => {
      const turn = Math.floor(index / 20) * ((Math.PI * 2) / around);
      return [(index % 20) / 20, ((index % 20) + 1) / 20].map((share) => point(turn, share * 85 * radians));
    }),
    ...Array.from({ length: around * 6 * up }, (_, index) => {
      const rise = (Math.floor(index / (around * 6)) + 1) * 15 * radians;
      return [index * step, (index + 1) * step].map((turn) => point(turn, rise));
    }),
  ];
  const inSlit = ({ x, y, z }: THREE.Vector3) => Math.abs(x) < slitHalfWidth && z < 2.3 && y > 0.35;
  return new THREE.BufferGeometry().setFromPoints(segments.filter((ends) => !ends.some(inSlit)).flat());
};

const createTelescope = (steel: THREE.Material, dark: THREE.Material) => {
  const tube = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, z: number) => {
    const mesh = new THREE.Mesh(geometry.rotateX(Math.PI / 2), material);
    mesh.position.z = z;
    tube.add(mesh);
  };
  add(new THREE.CylinderGeometry(0.44, 0.44, 2.3, 32, 1, true), steel, -0.55);
  add(new THREE.CylinderGeometry(0.5, 0.5, 0.18, 32), dark, 0.6);
  add(new THREE.CylinderGeometry(0.49, 0.49, 0.12, 32, 1, true), dark, -1.68);
  add(new THREE.CylinderGeometry(0.13, 0.13, 0.5, 16), dark, 0.9);
  const fork = new THREE.Group();
  for (const x of [-0.6, 0.6]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.7, 0.4), dark);
    arm.position.set(x, -0.62, 0);
    fork.add(arm);
  }
  fork.add(tube);
  return { fork, tube };
};

const ridge = (radius: number, height: number, seed: number, color: string) => {
  const steps = 360;
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const angle = ((step % steps) / steps) * Math.PI * 2;
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    const top = height * (0.25 + cloudNoise(x * 2.4 + seed, z * 2.4 + seed, seed)) ** 1.6;
    return [x * radius, top, z * radius] as const;
  });
  const triangles = points.slice(1).flatMap((next, index) => {
    const [x, top, z] = points[index]!;
    const [nextX, nextTop, nextZ] = next;
    return [x, -30, z, nextX, -30, nextZ, x, top, z, x, top, z, nextX, -30, nextZ, nextX, nextTop, nextZ];
  });
  return new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(triangles, 3)),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
  );
};

const createTrees = () => {
  const random = seededRandom(21);
  const trees = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1, 4, 7),
    new THREE.MeshStandardMaterial({ color: "#0d1a1c", roughness: 1 }),
    260,
  );
  const place = new THREE.Object3D();
  for (let index = 0; index < trees.count; index += 1) {
    const angle = random() * Math.PI * 2;
    const distance = 30 + random() ** 0.7 * 60;
    const size = 0.7 + random() * 1.1;
    place.position.set(Math.cos(angle) * distance, size * 1.7 - 1.2, Math.sin(angle) * distance);
    place.scale.set(size, size * (0.9 + random() * 0.5), size);
    place.updateMatrix();
    trees.setMatrixAt(index, place.matrix);
  }
  return trees;
};

/** A soft pool of light on the ground around the door. */
const createGlow = () => {
  const geometry = new THREE.CircleGeometry(9, 48).rotateX(-Math.PI / 2);
  const distance = geometry.getAttribute("position");
  const colors = Array.from({ length: distance.count }, (_, index) => (index === 0 ? [0.05, 0.026, 0.01] : [0, 0, 0]));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors.flat(), 3));
  const glow = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.position.y = 0.03;
  return glow;
};

/** The hill, the building and the telescope inside it. Only the dome and the telescope move. */
export const createObservatory = () => {
  const root = new THREE.Group();
  const paint = withSlit(
    new THREE.MeshStandardMaterial({
      color: "#dfe6f2",
      roughness: 0.55,
      metalness: 0.1,
      side: THREE.DoubleSide,
      transparent: true,
    }),
  );
  const steel = new THREE.MeshStandardMaterial({
    color: "#c7d2e4",
    roughness: 0.35,
    metalness: 0.4,
    side: THREE.DoubleSide,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: "#2b3347",
    roughness: 0.6,
    metalness: 0.4,
    side: THREE.DoubleSide,
  });
  const trim = new THREE.MeshStandardMaterial({ color: "#8e9bb4", roughness: 0.5, metalness: 0.3, transparent: true });
  const seam = new THREE.LineBasicMaterial({ color: "#24304a", transparent: true, opacity: 0.55 });
  const lamp = new THREE.MeshBasicMaterial({ color: "#ffc27a" });
  const wallPaint = new THREE.MeshStandardMaterial({
    color: "#c9d2e2",
    roughness: 0.85,
    side: THREE.DoubleSide,
    transparent: true,
  });

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(260, 64).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: "#101a22", roughness: 1 }),
  );
  root.add(ground, createGlow(), createTrees());
  root.add(ridge(250, 46, 3, "#101b33"), ridge(190, 27, 11, "#0b1427"), ridge(130, 11, 23, "#080f1d"));

  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(domeRadius, domeRadius + 0.1, wallHeight, 64, 1, true),
    wallPaint,
  );
  wall.position.y = wallHeight / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(domeRadius + 0.04, 0.1, 12, 96).rotateX(Math.PI / 2), trim);
  rim.position.y = wallHeight;
  root.add(wall, rim);
  // Windows all the way round, because the camera walks around the building to face each target.
  for (let angle = 0; angle < 360; angle += 30) {
    const door = angle % 180 === 0;
    const [width, height, base] = door ? [0.85, 1.6, 0] : [0.5, 0.5, 1.1];
    const light = new THREE.Mesh(new THREE.PlaneGeometry(width, height), lamp);
    const turn = angle * radians;
    light.position.set(Math.sin(turn) * (domeRadius + 0.12), base + height / 2, -Math.cos(turn) * (domeRadius + 0.12));
    light.rotation.y = Math.PI - turn;
    root.add(light);
  }

  const dome = new THREE.Group();
  dome.position.y = wallHeight;
  dome.add(new THREE.Mesh(new THREE.SphereGeometry(domeRadius, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2), paint));
  for (const x of [-slitHalfWidth, slitHalfWidth]) dome.add(new THREE.Mesh(slitRail(x), trim));
  dome.add(new THREE.LineSegments(domeSeams(), seam));
  const inside = new THREE.PointLight("#ff8f5a", 60, 9);
  inside.position.set(0, 0.5, 0.6);
  dome.add(inside);
  root.add(dome);

  const { fork, tube } = createTelescope(steel, dark);
  const pivotHeight = wallHeight + 0.55;
  fork.position.y = pivotHeight;
  const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, pivotHeight - 1.3, 24), dark);
  pier.position.y = (pivotHeight - 1.3) / 2;
  root.add(fork, pier);

  const moonlight = new THREE.DirectionalLight("#b4ccff", 2.1);
  root.add(moonlight, new THREE.HemisphereLight("#6f8fd6", "#0a0f1c", 0.75));

  return {
    root,
    pivot: new THREE.Vector3(0, pivotHeight, 0),
    /** Turns the dome and the telescope together, so the telescope always looks out of the slit. */
    aim(azimuth: number, altitude: number) {
      dome.rotation.y = -azimuth * radians;
      fork.rotation.y = -azimuth * radians;
      tube.rotation.x = altitude * radians;
    },
    /** The moon stays behind the viewer's shoulder, so the dome always has a bright side and a dark side. */
    lightFrom(yaw: number) {
      const angle = (yaw + 118) * radians;
      moonlight.position.set(Math.sin(angle) * 40, 24, -Math.cos(angle) * 40);
    },
    /** 1 is the closed building. It fades while the camera moves in, so nothing hides the sky. */
    setSolid(opacity: number) {
      dome.visible = opacity > 0.01;
      wall.visible = dome.visible;
      rim.visible = dome.visible;
      paint.opacity = opacity;
      trim.opacity = opacity;
      wallPaint.opacity = opacity;
      seam.opacity = opacity * 0.55;
    },
    flash(strength: number) {
      inside.intensity = 60 + strength * 260;
    },
  };
};
