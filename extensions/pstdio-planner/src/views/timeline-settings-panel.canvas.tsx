import type { CanvasMeta } from "@pstdio/canvas";
import type { GuestHost } from "@pstdio/sdk/extensions";
import { TimelineSettings } from "./timeline-settings-panel";

const host = {
  extensionId: "pstdio.planner",
  async call() {
    return { outcome: { ok: true, status: "success" } };
  },
  onEvent: () => () => {},
} as unknown as GuestHost;

const TimelineSettingsPreview = () => <TimelineSettings host={host} />;

export default {
  title: "Extensions/Planner/Tracks and milestones settings",
  component: TimelineSettingsPreview,
} satisfies CanvasMeta<typeof TimelineSettingsPreview>;

export const Default = {};
