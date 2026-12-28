import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { NativeChatView } from "./native-chat-view";

test("a suggested reply is offered only while the message it answers is the latest", () => {
  const message = (id: string, role: "assistant" | "user" | "system") => ({
    id,
    role,
    parts: [{ type: "text" as const, text: id }],
  });
  const session = createChatSession({
    // Codex and Claude Code record token usage as a system message after the reply.
    initial: { messages: [message("reply", "assistant"), message("usage", "system")] },
    query: async () => ({}),
    action: async () => ({}),
  });
  const offered = () =>
    renderToStaticMarkup(
      <WorkbenchThemeProvider>
        <NativeChatView session={session} conversationKey="watcher" action={undefined} />
      </WorkbenchThemeProvider>,
    ).includes("Open the pull request");

  expect(offered()).toBe(false);
  session.accept({
    revision: 1,
    snapshot: { suggestedReply: { messageId: "reply", text: "Open the pull request" } },
  });
  expect(offered()).toBe(true);
  session.accept({ revision: 2, snapshot: { streaming: true } });
  expect(offered()).toBe(false);
  session.accept({
    revision: 3,
    snapshot: { streaming: false, messages: [message("reply", "assistant"), message("next", "user")] },
  });
  expect(offered()).toBe(false);
});
