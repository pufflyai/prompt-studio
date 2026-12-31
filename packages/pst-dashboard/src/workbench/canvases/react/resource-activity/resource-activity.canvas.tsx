import { Box, Stack, Text } from "@chakra-ui/react";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { useState } from "react";
import { createWorkbench } from "../../../model/index";
import type { ResourceActivityBinding } from "../../../model/registries/resources/resource-activity";
import { WorkbenchResourceActivity } from "../../../shell/resource-activity/resource-activity";
import { frame, variants } from "../../example-frame";
import * as ResourceActivityExamples from "../resource-changes/resource-activity.examples";
import * as MarkdownCommentComposerExamples from "./markdown-comment-composer.examples";

const resource: ResourceRef = { projectId: "canvas", extensionId: "canvas.tickets", type: "ticket", id: "PS-1" };
const localUser = { type: "user" as const, id: "device:canvas-mac", name: "Sam Rivera" };
const teammate = { type: "user" as const, id: "user:jordan", name: "Jordan Lee" };

type Variation = "thread" | "main" | undefined;

const createActivity = (typing: Variation) => {
  const channel = new EventTarget();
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
    return comment.id;
  })();
  const bindingFor = (writer: typeof localUser): ResourceActivityBinding => ({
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
        const saved = await api.importEntry(target, {
          entry: input,
          author: writer,
          createdAt: entry.createdAt,
          source: target,
        });
        channel.dispatchEvent(new Event("change"));
        return saved;
      },
    },
    typing: async (_, signal) => {
      channel.dispatchEvent(
        new CustomEvent("typing", { detail: { ...signal, deviceId: writer.id, name: writer.name } }),
      );
    },
    watch: async (_resource, input) => {
      const root = await ready;
      if (input.signal.aborted) return;
      channel.addEventListener("change", input.onChange, { signal: input.signal });
      channel.addEventListener(
        "typing",
        (event) => {
          const { detail } = event as CustomEvent;
          input.onTyping?.({ ...detail, deviceId: detail.deviceId === writer.id ? null : detail.deviceId });
        },
        {
          signal: input.signal,
        },
      );
      // Jordan keeps writing while Sam can type in either composer without seeing their own echo.
      const pulse = () =>
        channel.dispatchEvent(
          new CustomEvent("typing", {
            detail: {
              deviceId: teammate.id,
              participantId: teammate.id,
              name: teammate.name,
              thread: typing === "thread" ? root : null,
              active: true,
            },
          }),
        );
      if (typing) {
        pulse();
        const timer = setInterval(pulse, 2000);
        input.signal.addEventListener("abort", () => clearInterval(timer), { once: true });
      }
      input.onReady?.();
      await new Promise<void>((resolve) => input.signal.addEventListener("abort", () => resolve(), { once: true }));
    },
  });
  const panel = (writer: typeof localUser) => ({ workbench: createWorkbench(), binding: bindingFor(writer), writer });
  return { sam: panel(localUser), jordan: panel(teammate) };
};

const ActivityPanel = (props: { typing?: Variation }) => {
  const [
    {
      sam: { workbench, binding },
    },
  ] = useState(() => createActivity(props.typing));
  return (
    <Box w="full" maxW="40rem">
      <WorkbenchResourceActivity workbench={workbench} binding={binding} resource={resource} visible />
    </Box>
  );
};

const meta = {
  description:
    "A ticket's Activity with threaded replies. Hover a comment to reply in a popover; Enter sends and Shift+Enter starts a new line.",
};
const ThreadState = { render: () => <ActivityPanel /> };
const ThreadTyping = { name: "Typing under a thread", render: () => <ActivityPanel typing="thread" /> };
const MainTyping = { name: "Typing above a new comment", render: () => <ActivityPanel typing="main" /> };

const TwoParticipants = () => {
  const [{ sam, jordan }] = useState(() => createActivity(undefined));
  return (
    <Stack gap="lg">
      {[sam, jordan].map(({ writer, workbench, binding }) => (
        <Box key={writer.id} as="section" aria-label={writer.name} maxW="40rem">
          <Text textStyle="label/M/medium">{writer.name}</Text>
          <WorkbenchResourceActivity workbench={workbench} binding={binding} resource={resource} visible />
        </Box>
      ))}
    </Stack>
  );
};

const LiveTyping = {
  name: "Two participants",
  description:
    "Type in either panel to see the other participant’s view. Pause for four seconds, send, or leave the editor to clear the indicator.",
  render: () => <TwoParticipants />,
};

export default { title: "Product/Workbench/Resources/Activity" };

export const Thread = {
  name: "Activity panel",
  ...variants(meta, {
    Thread: ThreadState,
    "Typing under a thread": ThreadTyping,
    "Typing above a new comment": MainTyping,
    "Two participants": LiveTyping,
  }),
};

export const Compose = {
  name: "Comment on a selection",
  ...frame(MarkdownCommentComposerExamples.default, MarkdownCommentComposerExamples.Compose),
};

export const SharedActivity = {
  name: "Unread changes",
  ...variants(ResourceActivityExamples.default, {
    "Shared activity": ResourceActivityExamples.SharedActivity,
    "Sessions navigation": ResourceActivityExamples.SessionsNavigation,
  }),
};
