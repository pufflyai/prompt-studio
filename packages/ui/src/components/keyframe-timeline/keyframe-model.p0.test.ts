import { expect, test } from "bun:test";
import { editKeyframe, moveLoopBoundary, sampleTrack, selectedKeyframe, snapTime, timeLabel } from "./keyframe-model";

const track = {
  id: "opacity",
  label: "Opacity",
  keyframes: [
    { id: "a", time: 0, value: 0 },
    { id: "b", time: 1, value: 1 },
  ],
};
test("time edits snap to frames and stay inside the duration", () => {
  expect(snapTime(0.123, 2, 25)).toBe(0.12);
  expect(snapTime(-1, 2, 25)).toBe(0);
  expect(snapTime(3, 2, 25)).toBe(2);
  expect(editKeyframe(track, "b", { time: 0.123 }, 2, 25).keyframes[1].time).toBe(0.12);
});
test("moving onto an occupied frame preserves both authored keys", () => {
  expect(editKeyframe(track, "b", { time: 0 }, 2, 25)).toEqual(track);
  expect(editKeyframe(track, "a", { value: 0.25 }, 2, 25).keyframes[0].value).toBe(0.25);
});
test("new keys sample the track with linear and held interpolation", () => {
  expect(sampleTrack(track, 0.5)).toBe(0.5);
  expect(
    sampleTrack({ ...track, keyframes: [{ ...track.keyframes[0], easing: "hold" }, track.keyframes[1]] }, 0.5),
  ).toBe(0);
  expect(sampleTrack(track, 3)).toBe(1);
});

test("value and interpolation edits preserve authored subframe times", () => {
  const authored = { ...track, keyframes: [{ id: "subframe", time: 0.25, value: 4 }] };
  expect(editKeyframe(authored, "subframe", { value: 5 }, 2, 25).keyframes[0].time).toBe(0.25);
  expect(editKeyframe(authored, "subframe", { easing: "hold" }, 2, 25).keyframes[0].time).toBe(0.25);
});

test("a removed track selection never resolves a reused key ID in another track", () => {
  expect(selectedKeyframe([track], { trackId: "removed", keyframeId: "a" })).toBeUndefined();
  expect(selectedKeyframe([track], { trackId: track.id, keyframeId: "a" })?.keyframe.value).toBe(0);
});

test("editing values preserves authored neighbours that share a display frame", () => {
  const authored = {
    ...track,
    keyframes: [
      { id: "a", time: 0.1, value: 1 },
      { id: "b", time: 0.11, value: 2 },
    ],
  };
  expect(editKeyframe(authored, "a", { value: 3 }, 2, 25).keyframes[0]).toEqual({ id: "a", time: 0.1, value: 3 });
});

test("loop boundaries snap to frames while preserving a positive range", () => {
  const range = { start: 0.5, end: 1.5 };
  expect(moveLoopBoundary(range, "start", 0.123, 2, 25)).toEqual({ start: 0.12, end: 1.5 });
  expect(moveLoopBoundary(range, "start", -1, 2, 25)).toEqual({ start: 0, end: 1.5 });
  expect(moveLoopBoundary(range, "end", 3, 2, 25)).toEqual({ start: 0.5, end: 2 });
  expect(moveLoopBoundary(range, "start", 2, 2, 25).start).toBeCloseTo(1.44);
  expect(moveLoopBoundary(range, "end", 0, 2, 25).end).toBeCloseTo(0.56);
});

test("a positive animation shorter than one frame retains valid loop endpoints", () => {
  const range = { start: 0, end: 0.01 };
  expect(moveLoopBoundary(range, "start", 1, 0.01, 25)).toEqual(range);
  expect(moveLoopBoundary(range, "end", -1, 0.01, 25)).toEqual(range);
});

test("a timeline can count in frames instead of timecode", () => {
  expect(timeLabel(2.5, 24)).toBe("0:02:12");
  expect(timeLabel(2.5, 24, "frames")).toBe("60");
});
