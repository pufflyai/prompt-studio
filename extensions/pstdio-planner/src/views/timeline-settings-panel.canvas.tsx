import { Box } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import type { GuestHost } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import type { Deadline } from "../timeline/contracts";
import { TimelineSettings } from "./timeline-settings-panel";

const createHost = () => {
  let tracks = [
    { id: "track-product", name: "Product" },
    { id: "track-platform", name: "Platform" },
  ];
  let deadlines: Deadline[] = [
    { id: "milestone-preview", name: "Preview", date: "2026-12-11" },
    { id: "milestone-release", name: "Release", date: "2026-12-18" },
  ];
  let version = 0;
  let requestId: string | undefined;
  let notify: ((payload: unknown) => void) | undefined;
  const snapshot = () => ({ generation: 1, version, data: { tracks, deadlines }, stale: false, fetching: false });
  return {
    extensionId: "pstdio.planner",
    propsStore: {
      get: () => ({ commandQueries: { owner: "timeline-settings-preview", values: [] } }),
      subscribe: () => () => {},
    },
    onEvent(scope: string, handler: (payload: unknown) => void) {
      if (scope === "commands.query") notify = handler;
      return () => {
        if (notify === handler) notify = undefined;
      };
    },
    async call(
      method: string,
      input: { commandId?: string; operation?: string; requestId?: string; params?: Record<string, string> },
    ) {
      if (method === "commands.query") {
        if (input.operation === "close") return;
        if (input.operation === "observe") requestId = input.requestId;
        return snapshot();
      }
      const { track, deadline, date, name } = input.params ?? {};
      switch (input.commandId?.split(".command.")[1]) {
        case "timeline.track.create":
          tracks = [...tracks, { id: crypto.randomUUID(), name }];
          break;
        case "timeline.track.rename":
          tracks = tracks.map((entry) => (entry.id === track ? { ...entry, name } : entry));
          break;
        case "timeline.deadline.create":
          deadlines = [...deadlines, { id: crypto.randomUUID(), date, name }];
          break;
        case "timeline.deadline.update":
          deadlines = deadlines.map((entry) =>
            entry.id === deadline ? { ...entry, date: date ?? entry.date, name: name ?? entry.name } : entry,
          );
          break;
        default:
          throw new Error(`Unexpected preview command: ${input.commandId}`);
      }
      version++;
      notify?.({ requestId, snapshot: snapshot() });
      return { outcome: { ok: true, status: "success" } };
    },
  } as unknown as GuestHost;
};

const TimelineSettingsPreview = () => {
  const [host] = useState(createHost);
  return (
    <ChakraProvider value={psTheme}>
      <Box h="600px">
        <TimelineSettings host={host} />
      </Box>
    </ChakraProvider>
  );
};

export default {
  title: "Extensions/Planner/Tracks and milestones settings",
  component: TimelineSettingsPreview,
} satisfies CanvasMeta<typeof TimelineSettingsPreview>;

export const Default = {};
