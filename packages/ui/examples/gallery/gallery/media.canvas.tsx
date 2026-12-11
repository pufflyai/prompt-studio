import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { KeyframeTimelineExamples } from "./media/keyframe-timeline";
import { TerminalExamples } from "./media/terminal";
import { TerminalSessionNoticeExamples } from "./media/terminal-session-notice";

export default {
  title: "Design system/Gallery/Media",
  description: "Terminal and keyframe timeline.",
} satisfies CanvasMeta;

export const KeyframeTimeline = {
  description:
    "One compact transport toolbar with a visible repeat toggle. Pinch or Ctrl-scroll over the time ruler to zoom around the pointer; minimum zoom fits the tracks without horizontal overflow, and ordinary scrolling stays native. Right-click a track to add a keyframe at that position; its menu names the track and time. Right-click a keyframe to delete it. Shift+F10 opens the same menus from a focused track label or key. The active track is highlighted across its row. Groups use the app's rotating chevrons and shared reveal motion, including reduced motion; collapsed rows stay mounted and leave keyboard navigation. Drag the playhead along its full height or scrub empty track space. Selecting a key or marker aligns the playhead with its exact authored time. Tracks retain diamond keys, markers, frame snapping, loop handles and keyboard or pointer timing edits. Selection adds no detail row; values and interpolation belong to the caller. Omit onTracksChange for read-only tracks. Arrow keys move a focused key by one frame; Shift moves ten. Delete removes it.",
  render: () => <Gallery title="Keyframe timeline" example={KeyframeTimelineExamples} />,
} satisfies CanvasFrame;

export const Terminal = {
  render: () => <Gallery title="Terminal" example={TerminalExamples} />,
} satisfies CanvasFrame;

export const TerminalSessionFeedback = {
  render: () => <Gallery title="Terminal session feedback" example={TerminalSessionNoticeExamples} />,
} satisfies CanvasFrame;
