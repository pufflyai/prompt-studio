import { expect, test } from "bun:test";
import type { ChatPanel } from "@pstdio/ui/chat-ui";
import type { ComponentProps, ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatActionPreview } from "../../extension-host/contributions/chat-action-operations";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import type { NativeChatHostProps } from "./native-chat-host";
import { projectQueuedFollowUps } from "./native-chat-queue";
import { NativeChatView } from "./native-chat-view";

const capture = () => {
  const actions: unknown[] = [];
  const session = createChatSession({
    query: async () => ({}),
    action: async (action) => {
      actions.push(action);
      return {};
    },
  });
  let panel!: ReactElement<ComponentProps<typeof ChatPanel>>;
  const Host = ({ children }: NativeChatHostProps) => {
    panel = children({}) as typeof panel;
    return null;
  };
  renderToStaticMarkup(
    <WorkbenchThemeProvider>
      <NativeChatView session={session} action={undefined} conversationKey="queue" Host={Host} />
    </WorkbenchThemeProvider>,
  );
  return { session, actions, callbacks: panel.props };
};

for (const operation of ["remove", "move"] as const) {
  test(`a stale native queue ${operation} reports its missing request without escaping the callback`, async () => {
    const { callbacks, session, actions } = capture();
    expect(() => {
      if (operation === "remove") callbacks.onQueuedFollowUpRemove!("gone");
      else callbacks.onQueuedFollowUpMove!("gone", "up", 1);
    }).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(session.getSnapshot().error).toBe("The queued request is no longer available.");
    expect(actions).toEqual([]);
  });
}

test("native queue move preserves the captured request revision after its live row disappears", async () => {
  const { callbacks, actions } = capture();
  const source = {
    id: "gone",
    prompt: "Captured",
    revision: "saved-revision",
    model: "B",
    params: { thinking: "high" },
  };
  const target = { id: "anchor", prompt: "Destination", revision: "anchor-revision" };
  callbacks.onQueuedFollowUpMove!(source.id, "up", 1, { source, items: [target, source], target, placement: "before" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(actions).toMatchObject([
    { type: "queue", operation: "move", item: source, target, placement: "before", direction: "up", steps: 1 },
  ]);
});

test("removing a projected merge target carries the visible request instead of the old saved row", async () => {
  const { callbacks, session, actions } = capture();
  const projected = { id: "target", position: 2, revision: "saved-target", prompt: "First\n\nSecond" };
  callbacks.onQueuedFollowUpRemove!(projected.id, projected);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(actions).toMatchObject([{ type: "queue", operation: "remove", item: projected }]);
  await session.dispose();
});

test("reordering leaves a held delivery in its saved slot", () => {
  const first = { id: "first", revision: "first-revision", prompt: "First" };
  const last = { id: "last", revision: "last-revision", prompt: "Last" };
  const held = {
    id: "held",
    revision: "held-revision",
    prompt: "Held",
    steeringDelivery: { id: "delivery", runStartedAt: "run" },
  };
  const change = {
    intent: {
      action: { type: "queue", operation: "move", item: last, target: first, placement: "before", direction: "up" },
    },
    status: "writing",
  } as ChatActionPreview;
  expect(projectQueuedFollowUps([first, held, last], [change])).toEqual([last, held, first]);
});

test("an in-flight settings update projects the model and parameters used by dependent gestures", () => {
  const item = { id: "slot-1", revision: "first", prompt: "Prompt", model: "old" };
  const harness = { harnessId: "codex", model: "new", params: { effort: "high" } };
  const pending: ChatActionPreview = {
    id: Symbol("queue update"),
    domain: "chat-action",
    title: "Update queued request",
    subjects: [],
    startedAt: 0,
    status: "writing",
    intent: {
      resource: "session-1",
      action: {
        type: "queue",
        operation: "update",
        item,
        values: { harness },
        attachments: [],
      },
    },
  };
  const updated = { ...item, values: { harness }, model: "new", params: { effort: "high" }, attachments: [] };
  expect(projectQueuedFollowUps([item], [pending])).toEqual([updated]);
});
