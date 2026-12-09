import { createExampleStore } from "../example-store";
import { exampleDefaults } from "../state-defaults";
import { kilnFrameRate, sampleKilnPlayback } from "./kiln-animation";
import type { KilnVector } from "./kiln-data";
import { kilnPositionAt } from "./kiln-position";

const stateStore = createExampleStore("kiln", exampleDefaults.kiln);
let snapshot = stateStore.getState();
let sourceState = JSON.stringify(snapshot);
const listeners = new Set<() => void>();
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
    return () => {
      listeners.delete(listener);
    };
  },
  connect(...args: Parameters<typeof stateStore.connect>) {
    const disconnect = stateStore.connect(...args);
    const timer = window.setInterval(() => {
      if (stateStore.getState().playing) update();
    }, 1000 / kilnFrameRate);
    return () => {
      window.clearInterval(timer);
      disconnect();
    };
  },
};

export const updateKilnVector = (
  objectId: string,
  property: "position" | "rotation" | "scale",
  axis: number,
  value: number,
) => {
  kilnStore.setState((state) => {
    const objectState = state.objectStates[objectId];
    if (!objectState) return state;
    const frame = snapshot.frame;
    const vector = [
      ...(property === "position" ? kilnPositionAt(objectState, frame) : objectState[property]),
    ] as KilnVector;
    vector[axis] = value;
    const animated = property === "position" && frame > 1;
    return {
      ...state,
      frame,
      playing: false,
      objectStates: {
        ...state.objectStates,
        [objectId]: animated
          ? {
              ...objectState,
              positionKeys: [
                ...(objectState.positionKeys ?? []).filter((key) => key.frame !== frame),
                { frame, position: vector },
              ].sort((a, b) => a.frame - b.frame),
            }
          : { ...objectState, [property]: vector },
      },
    };
  });
};

export const toggleKilnVisibility = (objectId: string) => {
  kilnStore.setState((state) => {
    const objectState = state.objectStates[objectId];
    if (!objectState) return state;
    return {
      ...state,
      objectStates: {
        ...state.objectStates,
        [objectId]: { ...objectState, visible: !objectState.visible },
      },
    };
  });
};
