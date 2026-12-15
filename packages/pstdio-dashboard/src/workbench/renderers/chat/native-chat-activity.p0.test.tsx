import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { NativeChatView } from "./native-chat-view";

test("a finished turn hides response activity while the running session can still be stopped", () => {
  const session = createChatSession({
    initial: {
      streaming: true,
      messages: [{ id: "reply", role: "assistant", parts: [{ type: "text", text: "Done" }] }],
    },
    query: async () => ({}),
    action: async () => ({}),
  });
  const render = () =>
    renderToStaticMarkup(
      <WorkbenchThemeProvider>
        <NativeChatView session={session} conversationKey="watcher" action={undefined} />
      </WorkbenchThemeProvider>,
    );

  expect(render()).toContain("data-chat-activity");
  session.accept({ revision: 1, snapshot: { turnIdle: true } });
  const idle = render();
  expect(idle).not.toContain("data-chat-activity");
  expect(idle).toContain("Interrupt response");
  session.accept({ revision: 2, snapshot: { turnIdle: false } });
  expect(render()).toContain("data-chat-activity");
});
