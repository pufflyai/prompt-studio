import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { ChatPanel } from "./chat-panel";

const EmptyApproval = () => null;

const renderActivity = (approvalActive = false) =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatPanel
        messages={[]}
        emptyStateTitle="Empty"
        emptyStateDescription="Start a conversation"
        chatInputPlaceholder="Message"
        streaming
        approvalPrompt={<EmptyApproval />}
        {...(approvalActive && { approvalActive })}
      />
    </ChakraProvider>,
  );

test("activity stays visible when the approval slot renders nothing", () => {
  expect(renderActivity()).toContain("Thinking…");
});

test("an explicitly active approval can hide the activity indicator", () => {
  expect(renderActivity(true)).not.toContain("Thinking…");
});
