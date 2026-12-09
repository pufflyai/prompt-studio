import { expect, test } from "bun:test";
import type { ReactElement } from "react";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { registerWorkbenchExtensionChatRenderers } from "./chat-renderer-contributions";
import type { ChatSession } from "./chat-session";
import { emptyWorkbenchExtensionMetadata } from "./extension-contributions";

test("native input routing follows its retained host owner across placements and reconnects", async () => {
  const viewId = "acme.chat.view.conversation";
  const open = () => {
    const workbench = createWorkbench();
    const calls: string[] = [];
    const record = (body: { params?: Record<string, unknown> }) => calls.push(body.params?.draftClientId as string);
    const registration = registerWorkbenchExtensionChatRenderers({
      workbench,
      projectId: "project",
      metadata: {
        ...emptyWorkbenchExtensionMetadata,
        views: [
          {
            id: viewId,
            localId: "conversation",
            extensionId: "acme.chat",
            title: "Chat",
            body: {
              kind: "chat",
              draftKey: "draft",
              queryHandlerId: "query",
              actionHandlerId: "action",
              stream: { kind: "command", extensionId: "acme.chat", id: "watch" },
            },
          },
        ],
      },
      executeCommand: async (_id, body) => {
        record(body);
        return {};
      },
      streamChatCommand: (_id, body, signal) => {
        record(body);
        return (async function* () {
          await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
        })();
      },
    });
    const render = (instanceId: string) =>
      (
        getWorkbenchRenderers(workbench)
          .getRenderer(viewId)!
          .render({
            workbench,
            instance: { instanceId, panelId: viewId, closable: true, resource: { type: "session", id: "s" } },
            panel: { id: viewId, title: "Chat", region: "main", rendererId: viewId },
            refresh: () => {},
          }) as ReactElement<{ session: ChatSession }>
      ).props.session;
    const session = render("main");
    const release = session.retain();
    return {
      session,
      calls,
      render,
      close: async () => {
        release();
        registration.dispose();
        await workbench.dispose();
      },
    };
  };
  const first = open(),
    other = open();
  try {
    await first.session.run({ type: "stop" });
    await other.session.run({ type: "stop" });
    expect(first.render("side")).toBe(first.session);
    first.session.reconnect();
    await first.session.run({ type: "stop" });
    expect(first.calls.length).toBeGreaterThanOrEqual(5);
    expect(new Set(first.calls).size).toBe(1);
    expect(typeof first.calls[0]).toBe("string");
    expect(first.calls[0]).toBeTruthy();
    expect(new Set(other.calls).size).toBe(1);
    expect(other.calls[0]).not.toBe(first.calls[0]);
  } finally {
    await first.close();
    await other.close();
  }
});
