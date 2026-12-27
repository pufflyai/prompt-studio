import * as THREE from "three";
import type { PlannedTarget } from "../data";
import { horizontal } from "../sky";
import { paintSkyObject } from "../target-picture";
import { createObservatory } from "./building";
import { createLabelPlacer } from "./labels";
import { createNightSky, groundDirection, skyDirection, skyRadius } from "./night-sky";

export interface DomeState {
  targets: PlannedTarget[];
  selectedId: string;
  hour: number;
  /** Looking up from inside the dome, instead of at the building from the hill. */
  inside: boolean;
}

const { clamp, degToRad, lerp, smoothstep } = THREE.MathUtils;
const cameraDistance = 12.5;
/** The shorter way round the horizon. */
const turnTowards = (from: number, to: number, share: number) => from + (((to - from + 540) % 360) - 180) * share;
const parked = { altitude: 24 };

const createSkyObjects = (targets: PlannedTarget[]) =>
  targets.map((target) => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    paintSkyObject(canvas, target.id);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    // Far larger than life, so each object can be recognised from the hill.
    sprite.scale.setScalar(27);
    sprite.position.copy(skyDirection(target)).multiplyScalar(skyRadius - 10);
    return { id: target.id, sprite };
  });

/** A guide laser from the telescope to its target. It is one unit long and stretched to fit. */
const createBeam = () => {
  const geometry = new THREE.CylinderGeometry(0.16, 0.035, 1, 12, 24, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  const position = geometry.getAttribute("position");
  const color = new THREE.Color("#7fc8f8");
  const colors = Array.from({ length: position.count }, (_, index) => {
    const light = (1 - position.getZ(index)) ** 1.5 * 0.85 + 0.12;
    return [color.r * light, color.g * light, color.b * light];
  });
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors.flat(), 3));
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
};

/** A shooting star every now and then. */
const createMeteor = () => {
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  geometry.setAttribute("color", new THREE.Float32BufferAttribute([1, 1, 1, 0, 0, 0], 3));
  const line = new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending }),
  );
  line.frustumCulled = false;
  const [start, end] = [new THREE.Vector3(), new THREE.Vector3()];
  let begins = 4;
  return {
    line,
    move(seconds: number, facing: number) {
      const age = (seconds - begins) / 0.9;
      line.visible = age > 0 && age < 1;
      if (age >= 1) {
        begins = seconds + 5 + Math.random() * 9;
        const azimuth = facing + Math.random() * 90 - 45;
        const altitude = 30 + Math.random() * 30;
        start.copy(groundDirection({ altitude, azimuth })).multiplyScalar(380);
        const fall = { altitude: altitude - 14, azimuth: azimuth + Math.random() * 36 - 18 };
        end.copy(groundDirection(fall)).multiplyScalar(380);
      }
      if (!line.visible) return;
      const points = geometry.getAttribute("position");
      const [head, tail] = [Math.min(1, age * 1.2), Math.max(0, age * 1.2 - 0.35)].map((share) =>
        start.clone().lerp(end, share),
      );
      points.setXYZ(0, head!.x, head!.y, head!.z);
      points.setXYZ(1, tail!.x, tail!.y, tail!.z);
      points.needsUpdate = true;
      line.material.opacity = 1 - age;
    },
  };
};

export const createDomeScene = (canvas: HTMLCanvasElement, overlay: HTMLElement, initial: DomeState) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 2000);
  const sky = createNightSky();
  const building = createObservatory();
  const objects = createSkyObjects(initial.targets);
  const beam = createBeam();
  const meteor = createMeteor();
  sky.turning.add(...objects.map(({ sprite }) => sprite));
  sky.root.add(meteor.line);
  scene.add(sky.root, building.root, beam);
  const placeLabels = createLabelPlacer(overlay, initial.targets);
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  let state = initial;
  let size = { width: 1, height: 1 };
  /** The view follows the telescope until someone drags the sky. */
  let following = true;
  let light = 0;
  const aimAt = ({ targets, selectedId, hour }: DomeState) => {
    const target = targets.find(({ id }) => id === selectedId) ?? targets[0]!;
    return horizontal(target, hour);
  };
  const first = aimAt(initial);
  const shown = {
    hour: initial.hour,
    azimuth: first.azimuth,
    altitude: Math.max(parked.altitude, first.altitude),
    yaw: first.azimuth - 14,
    pitch: 26,
    fov: 74,
    inside: initial.inside ? 1 : 0,
  };
  let zoom = 1;

  const moveTelescope = (ease: (speed: number) => number) => {
    shown.hour = lerp(shown.hour, state.hour, ease(5));
    const aim = aimAt({ ...state, hour: shown.hour });
    const risen = aim.altitude > 2;
    shown.azimuth = turnTowards(shown.azimuth, aim.azimuth, ease(1.9));
    shown.altitude = lerp(shown.altitude, risen ? aim.altitude : parked.altitude, ease(1.9));
    const off = Math.abs(((aim.azimuth - shown.azimuth + 540) % 360) - 180) + Math.abs(aim.altitude - shown.altitude);
    building.aim(shown.azimuth, shown.altitude);
    return risen ? 1 - smoothstep(off, 2, 14) : 0;
  };
  const moveCamera = (ease: (speed: number) => number) => {
    shown.inside = lerp(shown.inside, state.inside ? 1 : 0, ease(2.4));
    if (following) {
      shown.yaw = turnTowards(shown.yaw, state.inside ? shown.azimuth : shown.azimuth - 14, ease(1.5));
      const pitch = state.inside ? clamp(shown.altitude - 5, 8, 78) : clamp(shown.altitude * 0.44, 17, 31);
      shown.pitch = lerp(shown.pitch, pitch, ease(1.5));
    }
    shown.fov = lerp(shown.fov, (state.inside ? 62 : 74) * zoom, ease(6));
    const yaw = degToRad(shown.yaw);
    const hill = new THREE.Vector3(-Math.sin(yaw) * cameraDistance, 1.5, Math.cos(yaw) * cameraDistance);
    // Inside, the viewer sits on the telescope and turns with it.
    const aim = { altitude: shown.altitude, azimuth: shown.azimuth };
    const seat = building.pivot
      .clone()
      .addScaledVector(groundDirection(aim), -1.9)
      .addScaledVector(groundDirection({ ...aim, altitude: aim.altitude + 90 }), 1.15);
    camera.position.lerpVectors(hill, seat, shown.inside);
    camera.position.y += Math.sin(shown.inside * Math.PI) * 1.8;
    building.lightFrom(shown.yaw);
    camera.fov = shown.fov;
    camera.updateProjectionMatrix();
    const direction = groundDirection({ altitude: shown.pitch, azimuth: shown.yaw });
    camera.lookAt(direction.add(camera.position));
  };
  const drawBeam = (strength: number) => {
    const direction = groundDirection({ altitude: shown.altitude, azimuth: shown.azimuth });
    beam.position.copy(building.pivot).addScaledVector(direction, 1.7);
    const end = direction
      .clone()
      .multiplyScalar(skyRadius - 12)
      .add(camera.position);
    beam.scale.set(1, 1, end.distanceTo(beam.position));
    beam.lookAt(end);
    beam.material.opacity = strength * (1 - shown.inside);
    beam.visible = beam.material.opacity > 0.01;
  };

  const clock = new THREE.Timer();
  let request = 0;
  const draw = () => {
    request = window.requestAnimationFrame(draw);
    clock.update();
    const delta = Math.min(0.1, clock.getDelta());
    const seconds = calm.matches ? 0 : clock.getElapsed();
    const ease = (speed: number) => (calm.matches ? 1 : 1 - Math.exp(-delta * speed));
    const strength = moveTelescope(ease);
    moveCamera(ease);
    sky.setHour(shown.hour);
    sky.setTime(seconds, renderer.getPixelRatio() * clamp(size.height / 800, 0.7, 1.4));
    sky.root.position.copy(camera.position);
    if (!calm.matches) meteor.move(seconds, shown.yaw);
    building.setSolid(1 - smoothstep(shown.inside, 0.3, 0.8));
    light = Math.max(0, light - delta * 2.2);
    building.flash(light);
    drawBeam(strength);
    scene.updateMatrixWorld();
    placeLabels(camera, sky.turning, size, { azimuth: shown.yaw, reach: 20 * (1 - shown.inside) });
    renderer.render(scene, camera);
  };

  const resize = () => {
    size = { width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 };
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size.width, size.height, false);
    camera.aspect = size.width / size.height;
  };
  // A resized canvas is empty until it is drawn again, so draw before the browser paints.
  const observer = new ResizeObserver(() => {
    resize();
    window.cancelAnimationFrame(request);
    draw();
  });
  observer.observe(canvas);
  resize();

  const drag = (event: PointerEvent) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    following = false;
    const degreesPerPixel = shown.fov / size.height;
    shown.yaw -= event.movementX * degreesPerPixel;
    shown.pitch = clamp(shown.pitch + event.movementY * degreesPerPixel, -4, 88);
  };
  const press = (event: PointerEvent) => canvas.setPointerCapture(event.pointerId);
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    zoom = clamp(zoom * Math.exp(event.deltaY * 0.0012), 0.3, 1.25);
  };
  const steer = (event: KeyboardEvent) => {
    const step = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, 4], ArrowDown: [0, -4] }[event.key];
    if (!step) return;
    event.preventDefault();
    following = false;
    shown.yaw += step[0]!;
    shown.pitch = clamp(shown.pitch + step[1]!, -4, 88);
  };
  canvas.addEventListener("pointerdown", press);
  canvas.addEventListener("pointermove", drag);
  canvas.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("keydown", steer);
  draw();

  return {
    set(next: DomeState) {
      const moved = next.selectedId !== state.selectedId || next.inside !== state.inside;
      if (moved) {
        following = true;
        zoom = 1;
      }
      state = next;
      for (const { id, sprite } of objects) {
        const target = next.targets.find((item) => item.id === id);
        if (!target) continue;
        // Every photo makes the object easier to see.
        const clarity = Math.sqrt(Math.min(1, target.frames / target.goal));
        sprite.material.opacity = target.status === "skipped" ? 0.25 : 0.45 + 0.55 * clarity;
      }
    },
    flash() {
      light = 1;
    },
    dispose() {
      window.cancelAnimationFrame(request);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", press);
      canvas.removeEventListener("pointermove", drag);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("keydown", steer);
      scene.traverse((item) => {
        if (!(item instanceof THREE.Mesh || item instanceof THREE.Points || item instanceof THREE.Line)) return;
        item.geometry.dispose();
        for (const material of [item.material].flat()) material.dispose();
      });
      for (const { sprite } of objects) {
        sprite.material.map?.dispose();
        sprite.material.dispose();
      }
      renderer.dispose();
    },
  };
};
