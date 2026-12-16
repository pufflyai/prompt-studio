import { expect, test } from "bun:test";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { createWorkbench } from "../../model";
import { recordCreatedSession } from "../../renderers/chat/chat-references";
import { nativeChatSendHandlers } from "../../renderers/chat/native-chat-direct-send";
import { useResourceActivityComposer } from "../resource-activity/use-resource-activity-composer";
import { createWorkbenchResourceLinksModule } from "./resource-links-module";
import type { ResourceLinksService } from "./resource-links-types";

const ticket = { projectId: "project", type: "ticket", id: "ticket", shorthand: "PS-123", extensionId: "planner" };
const report = { ...ticket, type: "report", shorthand: "RP-6", id: "report", extensionId: "reports" };
const sessionRef = { projectId: "project", type: "session", id: "created", extensionId: "pstdio" };
const draft = { values: {}, attachments: [] };
test("only successful submissions link their own session and a failed link can retry without reposting", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const links: ResourceRef[][] = [];
  let reject = false;
  const service: ResourceLinksService = {
    search: async () => [{ resource: ticket }, { resource: report }],
    resolve: async () => [],
    list: async () => ({ items: [] }),
    subscribe: () => () => {},
    remove: async () => {},
    add: async (source, targets) => {
      if (reject) throw new Error("offline");
      links.push([source, ...targets]);
    },
  };
  workbench.registerModule(
    createWorkbenchResourceLinksModule({ canonicalize: (ref) => ref, createService: () => service }),
  );
  const activity = createMemoryActivity();
  const posts: string[] = [];
  let composer!: ReturnType<typeof useResourceActivityComposer>;
  const View = () => {
    composer = useResourceActivityComposer(
      workbench,
      {
        api: {
          ...activity,
          publish: async (resource, input) => {
            posts.push(input.body);
            const entry = await activity.publish(resource, input);
            return posts.length === 1 ? entry : { ...entry, sessionId: "comment-session" };
          },
        },
        capabilities: { comments: true },
        watch: async () => {},
      },
      ticket,
    );
    return null;
  };
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<View />);
    });
    const post = async () => {
      await act(async () => {
        composer.changeDraft({ ...composer.draft, body: "See #RP-6", key: crypto.randomUUID() });
        await composer.publish();
      });
    };
    await post();
    expect(posts[0]).toContain("[#RP-6](pst://extension-resource/report/report?");
    expect(links).toEqual([]);
    reject = true;
    await post();
    const retry = workbench.notifications.listNotifications()[0]!.actions![0]!;
    reject = false;
    await workbench.commands.executeCommand(retry.commandId, retry.args);
    expect(posts).toHaveLength(2);
    expect(links).toEqual([[{ ...sessionRef, id: "comment-session" }, report]]);
    const session = createChatSession({
      query: async () => ({}),
      action: async (action) => {
        if (action.type !== "submit") throw new Error("Expected submit");
        if (action.text.includes("reject")) throw new Error("rejected");
        recordCreatedSession(session, action.text, sessionRef);
        return { snapshot: { messages: [], streaming: false } };
      },
    });
    const handlers = nativeChatSendHandlers({
      host: {},
      session,
      conversation: {},
      draft,
      resource: { ...sessionRef, type: "session-draft", id: "draft" },
      references: composer.references,
      run: session.run,
      restoreFailedDraft: true,
    });
    await expect(handlers.onSubmitMessage("reject #PS-123", [])).rejects.toThrow("rejected");
    expect(session.getSnapshot().draft.text).toBe("reject #PS-123");
    expect(links).toHaveLength(1);
    await handlers.onSubmitMessage("Check #PS-123", []);
    expect(links[1]).toEqual([sessionRef, ticket]);
    await session.dispose();
  } finally {
    act(() => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
