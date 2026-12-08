import { type MediaClip, MediaTimeline, type MediaTrack } from "@pstdio/ui-core/timeline";
import { useState } from "react";

const tracks: readonly MediaTrack[] = [
  { id: "v2", label: "V2", kind: "title" },
  { id: "v1", label: "V1", kind: "video" },
  { id: "a1", label: "A1", kind: "audio" },
  { id: "a2", label: "A2", kind: "audio" },
];
const fps = 24;
const waveform = (count: number, frequency: number) =>
  Array.from({ length: count }, (_, i) => 0.18 + 0.72 * Math.abs(Math.sin(i * frequency) * Math.cos(i * 0.23)));
const initialClips: MediaClip[] = [
  { id: "title", track: "v2", label: "Title card", start: fps, end: 5 * fps },
  { id: "lower", track: "v2", label: "Lower third", start: 9 * fps, end: 12 * fps },
  { id: "open", track: "v1", label: "Open", start: 0, end: 6 * fps },
  { id: "street", track: "v1", label: "Street", start: 6 * fps, end: 13 * fps },
  { id: "close", track: "v1", label: "Close", start: 14 * fps, end: 20 * fps },
  { id: "score", track: "a1", label: "Score", start: 0, end: 16 * fps, waveform: waveform(56, 1.3) },
  { id: "voice", track: "a2", label: "Voice", start: 3 * fps, end: 11 * fps, waveform: waveform(42, 1.8) },
];

export function TimelineExample() {
  const [clips, setClips] = useState(initialClips);
  return (
    <MediaTimeline
      title="Timeline"
      fps={fps}
      durationFrames={20 * fps}
      initialFrame={5 * fps}
      clips={clips}
      onClipsChange={setClips}
      tracks={tracks}
    />
  );
}
