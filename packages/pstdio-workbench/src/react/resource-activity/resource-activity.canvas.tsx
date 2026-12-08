import { Box } from "@chakra-ui/react";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import type { ResourceActivityBinding } from "pstdio-dashboard/workbench-source/model/registries/resources/resource-activity.ts";
import { WorkbenchResourceActivity } from "pstdio-dashboard/workbench-source/shell/resource-activity/resource-activity.tsx";
import { useState } from "react";

const resource: ResourceRef = { projectId: "canvas", extensionId: "canvas.tickets", type: "ticket", id: "PS-1" };
const localUser = { type: "user" as const, id: "device:canvas-mac", name: "Sam Rivera" };
const teammate = { type: "user" as const, id: "user:jordan", name: "Jordan Lee" };

const createActivity = () => {
  const api = createMemoryActivity();
  const ready = (async () => {
    const comment = await api.importEntry(resource, {
      entry: { key: "comment", kind: "comment", body: "Can we keep the retry budget at 30 seconds?" },
      author: teammate,
      createdAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
      source: resource,
    });
    await api.importEntry(resource, {
      entry: { key: "reply", kind: "comment", body: "Yes, the harness never needs more.", replyToId: comment.id },
      author: localUser,
      createdAt: new Date(Date.now() - 3600_000).toISOString(),
      source: resource,
    });
    await api.importEntry(resource, {
      entry: { key: "second", kind: "comment", body: "Moved the flaky check into its own job." },
      author: localUser,
      createdAt: new Date(Date.now() - 600_000).toISOString(),
      source: resource,
    });
  })();
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: {
      ...api,
      query: async (input) => {
        await ready;
        return api.query(input);
      },
      // New comments come from the local user, as they would on this device.
      publish: async (target, input) => {
        const entry = await api.publish(target, input);
        return api.importEntry(target, { entry: input, author: localUser, createdAt: entry.createdAt, source: target });
      },
    },
    watch: async (_resource, input) => {
      input.onReady?.();
      await new Promise<void>((resolve) => input.signal.addEventListener("abort", () => resolve(), { once: true }));
    },
  };
  return { workbench: createWorkbench(), binding };
};

const ActivityPanel = () => {
  const [{ workbench, binding }] = useState(createActivity);
  return (
    <Box w="full" maxW="40rem">
      <WorkbenchResourceActivity workbench={workbench} binding={binding} resource={resource} visible />
    </Box>
  );
};

export default {
  title: "Resource Activity/Activity panel",
  description:
    "A ticket's Activity with threaded replies. Hover a comment to reply in a popover; Enter sends and Shift+Enter starts a new line.",
};
export const Thread = { render: () => <ActivityPanel /> };
