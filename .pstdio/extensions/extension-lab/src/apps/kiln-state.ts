import { createExampleStore } from "../example-store";
import { exampleDefaults } from "../state-defaults";
import { kilnFrameRate, sampleKilnPlayback } from "./kiln-animation";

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
