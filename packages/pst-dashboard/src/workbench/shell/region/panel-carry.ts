import type { WorkbenchPositionedRegion } from "../../model/registries/layout/panel-positions";
import { PANEL_DROP_DISTANCE } from "./panel-drop-collision";
import type { PanelLane } from "./panel-lanes";

const GLIDE_MS = 320;
// Eases in briefly and settles softly, so a big surface feels light but never overshoots.
const GLIDE_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
const LIFTED_EDGE = "var(--chakra-colors-border-emphasized)";
const LIFTED_LAYER = "3";

interface Point {
  x: number;
  y: number;
}

/**
 * How many neighbors a panel has passed after traveling this far. It passes one after a
 * short drag, or halfway across a small one. The way back needs a clear change of mind.
 */
export const passedNeighbors = (steps: number[], distance: number, passed: number) => {
  let traveled = 0;
  let count = 0;
  for (const [index, step] of steps.entries()) {
    const reach = Math.min(step / 2, PANEL_DROP_DISTANCE);
    if (distance <= traveled + (index < passed ? (reach * 2) / 3 : reach)) break;
    traveled += step;
    count = index + 1;
  }
  return count;
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** A zoomed canvas draws a panel larger or smaller than its layout. */
const drawnScale = (panel: HTMLElement, rect: DOMRect) => rect.width / panel.offsetWidth || 1;

/** The layers between the lane's shared frame and one of its panels. */
const layersAbove = (panel: HTMLElement, panels: HTMLElement[]) => {
  const layers: HTMLElement[] = [];
  let layer = panel.parentElement;
  while (layer && !panels.every((other) => layer!.contains(other))) {
    layers.push(layer);
    layer = layer.parentElement;
  }
  return layers;
};

const measureLane = (region: WorkbenchPositionedRegion, lane: PanelLane) => {
  const panels = lane.items.flatMap((item) => {
    const element = lane.find(item);
    return element ? [{ item, element }] : [];
  });
  // Finish anything still settling from the last move, so it is measured where it belongs.
  for (const { element } of panels) {
    for (const layer of [
      element,
      ...layersAbove(
        element,
        panels.map((panel) => panel.element),
      ),
    ])
      for (const running of layer.getAnimations()) running.finish();
  }
  const [start, end] = lane.axis === "x" ? (["left", "right"] as const) : (["top", "bottom"] as const);
  const measured = panels
    .map((panel) => ({ ...panel, rect: panel.element.getBoundingClientRect() }))
    .filter(({ rect }) => rect[end] > rect[start]);
  const index = measured.findIndex(({ item }) => item === region);
  if (index < 0 || measured.length < 2) return undefined;
  return {
    dragged: measured[index]!,
    before: measured.slice(0, index).reverse(),
    after: measured.slice(index + 1),
    size: (rect: DOMRect) => rect[end] - rect[start],
    gap: Math.max(0, measured[1]!.rect[start] - measured[0]!.rect[end]),
  };
};

/**
 * Carries a live panel along its lane while its neighbors slide aside. Everything moves by
 * translation, so no panel changes size or lays out again before the release makes it real.
 */
export const startPanelCarry = (region: WorkbenchPositionedRegion, lane: PanelLane) => {
  const measured = measureLane(region, lane);
  if (!measured) return undefined;
  const { dragged, before, after, size, gap } = measured;
  const neighbors = [...before, ...after];
  const elements = [dragged, ...neighbors].map(({ element }) => element);
  const still = reducedMotion();
  const scale = drawnScale(dragged.element, dragged.rect);
  const shift = (amount: number) => (lane.axis === "x" ? `${amount / scale}px 0px` : `0px ${amount / scale}px`);

  const undo: (() => void)[] = [];
  const apply = (element: HTMLElement, styles: Record<string, string>) => {
    for (const [name, value] of Object.entries(styles)) {
      const previous = element.style.getPropertyValue(name);
      undo.push(() => element.style.setProperty(name, previous));
      element.style.setProperty(name, value);
    }
  };
  for (const element of elements) {
    for (const layer of layersAbove(element, elements)) apply(layer, { overflow: "visible" });
    const splitter = element.parentElement?.querySelector<HTMLElement>(
      ":scope > [role=separator], :scope > [aria-hidden]:empty",
    );
    if (splitter) apply(splitter, { visibility: "hidden" });
  }
  for (const layer of [dragged.element, ...layersAbove(dragged.element, elements)])
    apply(layer, { "z-index": LIFTED_LAYER });
  for (const { element } of neighbors)
    apply(element, { translate: "0px 0px", transition: still ? "none" : `translate ${GLIDE_MS}ms ${GLIDE_EASING}` });
  apply(dragged.element, {
    background: "var(--chakra-colors-bg)",
    "border-radius": "var(--chakra-radii-sm)",
    outline: `1px solid ${LIFTED_EDGE}`,
    "outline-offset": "-1px",
    translate: "0px 0px",
  });

  const steps = (panels: typeof before) => panels.map(({ rect }) => size(rect) + gap);
  const room = size(dragged.rect) + gap;
  /** Neighbors passed so far. Negative toward the start of the lane. */
  let passed = 0;

  return {
    move(delta: Point) {
      const travel = Math.max(-sum(steps(before)), Math.min(delta[lane.axis], sum(steps(after))));
      const backward = travel < 0;
      const count = passedNeighbors(
        steps(backward ? before : after),
        Math.abs(travel),
        passed < 0 === backward ? Math.abs(passed) : 0,
      );
      passed = backward ? -count : count;
      dragged.element.style.translate = shift(travel);
      for (const [index, { element }] of before.entries()) element.style.translate = shift(index < -passed ? room : 0);
      for (const [index, { element }] of after.entries()) element.style.translate = shift(index < passed ? -room : 0);
    },
    /** Hands the panels back to the layout. They glide from where they are drawn to where it puts them. */
    release(commit: boolean) {
      const past = (passed < 0 ? before[-passed - 1] : after[passed - 1])?.item;
      const drawn = [dragged, ...neighbors].map(
        ({ item, element }) => [item, element.getBoundingClientRect()] as const,
      );
      for (const restore of undo.reverse()) restore();
      if (commit && past) lane.commit(past);
      if (!still) requestAnimationFrame(() => glidePanels(lane, region, drawn));
    },
  };
};
export type PanelCarry = NonNullable<ReturnType<typeof startPanelCarry>>;

const glidePanels = (
  lane: PanelLane,
  region: WorkbenchPositionedRegion,
  drawn: (readonly [PanelLane["items"][number], DOMRect])[],
) => {
  const panels = drawn.flatMap(([item, from]) => {
    const element = lane.find(item);
    if (!element) return [];
    const to = element.getBoundingClientRect();
    const scale = drawnScale(element, to);
    return [{ element, lifted: item === region, x: (from.left - to.left) / scale, y: (from.top - to.top) / scale }];
  });
  const elements = panels.map(({ element }) => element);
  const glides: Animation[] = [];
  const glide = (element: HTMLElement, from: Keyframe, to: Keyframe) => {
    const animation = element.animate([from, to], { duration: GLIDE_MS, easing: GLIDE_EASING });
    animation.pause();
    glides.push(animation);
  };
  for (const { element, lifted, x, y } of panels) {
    if (!lifted && Math.hypot(x, y) < 1) continue;
    const layer = { overflow: "visible", ...(lifted && { zIndex: LIFTED_LAYER }) };
    for (const above of layersAbove(element, elements)) glide(above, layer, layer);
    const surface = lifted && {
      zIndex: LIFTED_LAYER,
      background: "var(--chakra-colors-bg)",
      borderRadius: "var(--chakra-radii-sm)",
      outlineOffset: "-1px",
    };
    glide(
      element,
      { translate: `${x}px ${y}px`, ...surface, ...(lifted && { outline: `1px solid ${LIFTED_EDGE}` }) },
      { translate: "0px 0px", ...surface, ...(lifted && { outline: "1px solid transparent" }) },
    );
  }
  // The release lays out the app again. Waiting for that frame keeps it from eating the glide.
  requestAnimationFrame(() => {
    for (const animation of glides) animation.play();
  });
};
