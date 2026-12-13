import { createExampleStore } from "../example-store";
import { exampleDefaults } from "../state-defaults";
import { kilnFrameRate, sampleKilnPlayback } from "./kiln-animation";
import type { KilnVector } from "./kiln-data";

const stateStore = createExampleStore("kiln", exampleDefaults.kiln);
let snapshot = stateStore.getState();
let sourceState = JSON.stringify(snapshot);
const listeners = new Set<() => void>();
let playbackTimer: number | undefined;
const update = () => {
  const state = stateStore.getState();
  const frame = sampleKilnPlayback(state, Date.now());
  const nextSourceState = JSON.stringify(state);
  // Save acknowledgments can republish the same scene. Keep its snapshot stable
  // so React and the WebGL viewport do not redraw unchanged geometry.
  if (nextSourceState === sourceState && frame === snapshot.frame) return;
  sourceState = nextSourceState;
  snapshot = { ...state, frame };
  for (const listener of listeners) listener();
};
stateStore.subscribe(update);
export const kilnStore = {
  ...stateStore,
  getState: () => snapshot,
  subscribe(listener: () => void) {
    listeners.add(listener);
    if (playbackTimer === undefined) {
      playbackTimer = window.setInterval(() => {
        if (stateStore.getState().playing) update();
      }, 1000 / kilnFrameRate);
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        window.clearInterval(playbackTimer);
        playbackTimer = undefined;
      }
    };
  },
};

export const kilnObjectState = (state: typeof snapshot, id: string) =>
  state.objects[id] ?? exampleDefaults.kiln.objects[id];

/** Moves the object on the first frame, or keys its position at the current frame, as the showcase does. */
export const keyKilnPosition = (objectId: string, position: KilnVector) => {
  kilnStore.setState((state) => {
    const object = kilnObjectState(state, objectId);
    const frame = snapshot.frame;
    return {
      ...state,
      frame,
      playing: false,
      objects: {
        ...state.objects,
        [objectId]:
          frame === 1
            ? { ...object, position }
            : {
                ...object,
                positionKeys: [...object.positionKeys.filter((key) => key.frame !== frame), { frame, position }].sort(
                  (a, b) => a.frame - b.frame,
                ),
              },
      },
    };
  });
};

export const setKilnColor = (objectId: string, color: string) =>
  kilnStore.setState((state) => ({
    ...state,
    objects: { ...state.objects, [objectId]: { ...kilnObjectState(state, objectId), color } },
  }));
