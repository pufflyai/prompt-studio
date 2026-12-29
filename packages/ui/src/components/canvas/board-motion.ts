import type { ResourceLiveUpdate } from "@pstdio/sdk/extensions";
import { useLayoutEffect, useRef, useState } from "react";
import { type BoardEvents, type BoardState, interpolateBoard } from "./board-state";

export type People = Extract<ResourceLiveUpdate<BoardState, BoardEvents>, { kind: "snapshot" }>["people"];
type Waypoint = { at: number; state: BoardState };
type Motion = { path: Waypoint[]; received: number; interval: number; end: number; to: BoardState };

export const sample = (motion: Motion, time: number) => {
  let from = motion.path[0]!;
  if (time <= from.at) return from.state;
  for (const point of motion.path) {
    if (time <= point.at) return interpolateBoard(from.state, point.state, (time - from.at) / (point.at - from.at));
    from = point;
  }
  return motion.to;
};

// Play a short path in order. Restarting a tween on every packet cuts corners and
// changes velocity even when the sender is moving at a steady speed.
const append = (previous: Motion | undefined, to: BoardState, now: number): Motion => {
  const gap = previous ? now - previous.received : Infinity;
  const interval = !previous || gap > 320 ? 32 : Math.max(gap, previous.interval - gap / 3);
  const end = previous ? now + Math.round(Math.min(240, Math.max(32, interval) + 16)) : now;
  const path: Waypoint[] = [];
  if (previous) {
    const from = sample(previous, now);
    // Identity and visibility changes apply now. Never play queued samples
    // through an opt-out, cancellation or a different drag.
    path.push({ at: now, state: interpolateBoard(from, to, 0) });
    const sameGesture =
      previous.to.dragging === to.dragging &&
      previous.to.selected === to.selected &&
      (previous.to.x === null) === (to.x === null) &&
      (previous.to.width === null) === (to.width === null);
    if (sameGesture) {
      for (const point of previous.path) {
        if (point.at > now && point.at < end && path.length < 12) path.push(point);
      }
    }
  }
  path.push({ at: end, state: to });
  return { path, received: now, interval, end, to };
};

export const retarget = (people: People, tracks: Map<string, Motion>, now: number) => {
  const active = new Map<string, Motion>();
  for (const person of people) {
    for (const { viewId, state } of person.views) {
      if (!state) continue;
      const previous = tracks.get(viewId);
      if (previous && JSON.stringify(previous.to) === JSON.stringify(state)) {
        active.set(viewId, previous);
        continue;
      }
      active.set(viewId, append(previous, state, now));
    }
  }
  return active;
};

// A whole roster arrives even when just one pointer moved. Only retarget changed views.
// Use the observed cadence for both sibling and relay views, bounded after idle periods.
export const useBoardMotion = (people: People) => {
  const [shown, show] = useState(people);
  const tracks = useRef(new Map<string, Motion>());
  useLayoutEffect(() => {
    const now = performance.now();
    const active = retarget(people, tracks.current, now);
    tracks.current = active;
    let frame = 0;
    const paint = () => {
      const time = performance.now();
      let moving = false;
      const next = people.map((person) => ({
        ...person,
        views: person.views.map((view) => {
          const motion = active.get(view.viewId);
          if (!motion || time >= motion.end) return view;
          moving = true;
          return { ...view, state: sample(motion, time) };
        }),
      }));
      show(moving ? next : people);
      if (moving) frame = requestAnimationFrame(paint);
    };
    paint();
    return () => cancelAnimationFrame(frame);
  }, [people]);
  return shown;
};
