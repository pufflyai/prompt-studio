import type * as THREE from "three";
import type { SkyPoint } from "../sky";
import { constellations } from "./constellations";
import { groundDirection, skyDirection } from "./night-sky";

export const compassLabels = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"].map((name, index) => ({
  name,
  azimuth: index * 45,
}));

/** The middle of each figure, where its name goes. */
export const figureLabels = constellations.map(({ name, stars }) => {
  const middle = Object.values(stars)
    .map(([ra, dec]) => skyDirection({ ra, dec }))
    .reduce((sum, direction) => sum.add(direction));
  return { name, direction: middle.normalize() };
});

/** Moves each HTML label to its place in the sky, so names stay readable, selectable and clickable. */
export const createLabelPlacer = (overlay: HTMLElement, targets: readonly (SkyPoint & { id: string })[]) => {
  const directions: Record<string, THREE.Vector3> = Object.fromEntries([
    ...targets.map((target) => [`target:${target.id}`, skyDirection(target)]),
    ...figureLabels.map(({ name, direction }) => [`figure:${name}`, direction]),
  ]);
  const ground: Record<string, THREE.Vector3> = Object.fromEntries(
    compassLabels.map(({ name, azimuth }) => [`compass:${name}`, groundDirection({ altitude: 1.2, azimuth })]),
  );
  const elements = [...overlay.querySelectorAll<HTMLElement>("[data-sky]")];
  /** `hidden` is the part of the horizon behind the building: its middle and half its width, in degrees. */
  return (
    camera: THREE.PerspectiveCamera,
    sky: THREE.Object3D,
    { width, height }: { width: number; height: number },
    hidden: { azimuth: number; reach: number },
  ) => {
    const middle = groundDirection({ altitude: 0, azimuth: hidden.azimuth });
    const behind = Math.cos((hidden.reach * Math.PI) / 180);
    for (const element of elements) {
      const key = element.dataset.sky!;
      const fixed = ground[key];
      const direction = fixed?.clone() ?? directions[key]!.clone().transformDirection(sky.matrixWorld);
      const { x, y, z } = direction;
      // The building covers the horizon behind it, and a little sky above that.
      const covered = y < 0.4 && (x * middle.x + z * middle.z) / Math.hypot(x, z) > behind;
      const risen = y > 0.01 && !(covered && !key.startsWith("target:"));
      const place = direction.multiplyScalar(400).add(camera.position).project(camera);
      const shown = risen && place.z < 1 && Math.abs(place.x) < 1.1 && Math.abs(place.y) < 1.1;
      element.style.visibility = shown ? "visible" : "hidden";
      if (!shown) continue;
      const [left, top] = [((place.x + 1) / 2) * width, ((1 - place.y) / 2) * height];
      element.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -50%)`;
    }
  };
};
