import { expect, test } from "bun:test";
import type { ChatPanel } from "@pstdio/ui/chat-ui";
import type { ComponentProps, ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import type { NativeChatHostProps } from "./native-chat-host";
import { NativeChatView } from "./native-chat-view";

test("draft typing persists the reply without re-rendering the native conversation host", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const persisted: string[] = [];
  const session = createChatSession({
    initial: { messages: [{ id: "history", role: "assistant", parts: [{ type: "text", text: "Earlier reply" }] }] },
    query: async () => ({}),
    action: async () => ({}),
    stageDraft: (draft) => persisted.push(draft.text),
    saveDraft: async () => {},
  });
  let panel!: ReactElement<ComponentProps<typeof ChatPanel>>;
  let hostRenders = 0;
  let tree: ReactTestRenderer | undefined;
  const Host = ({ children }: NativeChatHostProps) => {
    hostRenders++;
    panel = children({}) as typeof panel;
    return null;
  };
  try {
    await act(async () => {
      tree = create(
        <WorkbenchThemeProvider>
          <NativeChatView session={session} action={undefined} conversationKey="session" Host={Host} />
        </WorkbenchThemeProvider>,
      );
    });
    const initialRenders = hostRenders;
    await act(async () => panel.props.onChatInputChange?.("Unsent follow-up"));
    expect(session.getSnapshot().draft.text).toBe("Unsent follow-up");
    expect(persisted).toContain("Unsent follow-up");
    expect(hostRenders).toBe(initialRenders);
    expect(panel.props.chatInputDraft?.getSnapshot()).toBe("Unsent follow-up");

    await act(async () => session.changeDraft({ values: { model: "fixture-model" } }));
    expect(hostRenders).toBeGreaterThan(initialRenders);
    expect(panel.props.chatInputDraft?.getSnapshot()).toBe("Unsent follow-up");
  } finally {
    await act(async () => tree?.unmount());
    if (descriptor) Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", descriptor);
    else Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});
