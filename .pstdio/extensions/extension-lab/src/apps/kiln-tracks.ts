import type { KeyframeTrack } from "@pstdio/ui/keyframe-timeline";
import { kilnFrameTime, kilnTimeFrame } from "./kiln-animation";
import { kilnObjects } from "./kiln-data";
import { type KilnState, kilnObjectState, setKilnPositionKeys } from "./kiln-edits";
import { kilnPositionAt } from "./kiln-position";

/** One track per object. A key holds a whole position, so its numeric timeline value is unused. */
export const kilnTracks = (state: KilnState, shown: KeyframeTrack[]): KeyframeTrack[] =>
  kilnObjects.map(({ id, name }) => {
    const shownKeys = shown.find((track) => track.id === id)?.keyframes ?? [];
    const frames = [1, ...kilnObjectState(state, id).positionKeys.map((key) => key.frame)];
    return {
      id,
      label: name,
      keyframes: frames.map((frame) => {
        // A key keeps its identity while it moves, or dragging it past one frame would drop the pointer.
        const known = shownKeys.find((key) => kilnTimeFrame(key.time) === frame);
        const fresh = `${id}:${frame}`;
        const taken = shownKeys.some((key) => key.id === fresh);
        return { id: known?.id ?? (taken ? `${fresh}+` : fresh), time: kilnFrameTime(frame), value: 0 };
      }),
    };
  });

/** Applies the track the timeline changed. The first key is the object's starting position, so it stays in place. */
export const applyKilnTracks = (state: KilnState, before: KeyframeTrack[], after: KeyframeTrack[]) => {
  const track = after.find((entry, index) => entry !== before[index]);
  if (!track?.keyframes.some((key) => kilnTimeFrame(key.time) === 1)) return undefined;
  const object = kilnObjectState(state, track.id);
  const previous = before.find((entry) => entry.id === track.id)?.keyframes ?? [];
  return setKilnPositionKeys(
    state,
    track.id,
    track.keyframes.map((key) => {
      // A moved key takes its position along. A new one starts from the pose at its frame.
      const source = previous.find((entry) => entry.id === key.id) ?? key;
      return {
        frame: kilnTimeFrame(key.time),
        position: kilnPositionAt(object, kilnTimeFrame(source.time)),
      };
    }),
  );
};
