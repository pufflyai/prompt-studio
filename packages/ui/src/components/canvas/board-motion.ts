import type { ResourceLiveUpdate } from "@pstdio/sdk/extensions";
import { useLayoutEffect, useRef, useState } from "react";
import { type BoardEvents, type BoardState, interpolateBoard } from "./board-state";

export type People = Extract<ResourceLiveUpdate<BoardState, BoardEvents>, { kind: "snapshot" }>["people"];
type Motion = { from: BoardState; to: BoardState; start: number; interval: number; duration: number };

export const sample = (motion: Motion, time: number) =>
  motion.duration
    ? interpolateBoard(motion.from, motion.to, Math.max(0, time - motion.start) / motion.duration)
    : motion.to;

// A burst can contain several samples. Decay the observed gap by elapsed
// time, not packet count. Forget old cadence when a new gesture starts.
const cadence = (previous: Motion | undefined, now: number) => {
  if (!previous) return 48;
  const gap = now - previous.start;
  return gap > 500 ? 48 : Math.max(gap, previous.interval - gap / 3);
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
      const interval = cadence(previous, now);
      active.set(viewId, {
        from: previous ? sample(previous, now) : state,
        to: state,
        start: now,
        interval,
        duration: previous ? Math.min(320, Math.max(32, interval) + 16) : 0,
      });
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
    const paint = (time: number) => {
      let moving = false;
      const next = people.map((person) => ({
        ...person,
        views: person.views.map((view) => {
          const motion = active.get(view.viewId);
          if (!motion || time >= motion.start + motion.duration) return view;
          moving = true;
          return { ...view, state: sample(motion, time) };
        }),
      }));
      show(moving ? next : people);
      if (moving) frame = requestAnimationFrame(paint);
    };
    paint(now);
    return () => cancelAnimationFrame(frame);
  }, [people]);
  return shown;
};
