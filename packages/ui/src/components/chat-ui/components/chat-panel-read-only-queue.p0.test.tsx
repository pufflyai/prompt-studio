import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { ChatPanel } from "./chat-panel";

const renderQueue = (readOnlyQueue: boolean, text = "", pending = false, onSubmitNow?: () => void) =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatPanel
        messages={[]}
        chatInputDefaultValue={text}
        queuedFollowUps={[{ id: "queued", prompt: "Queued text", position: 1, sending: pending }]}
        readOnlyQueue={readOnlyQueue}
        onQueuedFollowUpUpdate={() => {}}
        onQueuedFollowUpRemove={() => {}}
        onQueuedFollowUpMove={() => {}}
        onSubmitNow={onSubmitNow}
        streaming
        onInterrupt={() => {}}
      />
    </ChakraProvider>,
  );

test("an editable queue exposes editing, removal and reordering", () => {
  const html = renderQueue(false);
  expect(html.includes('aria-label="Edit queued message:')).toBe(true);
  expect(html.includes('aria-label="Remove queued follow-up"')).toBe(true);
  expect(html.includes('aria-label="Drag queued follow-up')).toBe(true);
});

test("a read-only queue hides mutation controls while the online composer stays available", () => {
  const html = renderQueue(true);
  expect(html).toContain("Queued text");
  expect(html.includes('aria-label="Edit queued message:')).toBe(false);
  expect(html.includes('aria-label="Remove queued follow-up"')).toBe(false);
  expect(html.includes('aria-label="Drag queued follow-up')).toBe(false);
  expect(html).toContain('aria-label="Interrupt response"');
});

test("a typed draft keeps Interrupt available while a running queue is read-only", () => {
  const html = renderQueue(true, "Keep this draft while refreshing");
  expect(html.includes('aria-label="Interrupt response"')).toBe(true);
  expect(html.includes('aria-label="Queue message"')).toBe(false);
  expect(html.includes('contenteditable="false"')).toBe(false);
  expect(renderQueue(false, "Queue this message").includes('aria-label="Queue message"')).toBe(true);
});

test("an optimistic queue row appears without a sending status", () => {
  const html = renderQueue(false, "", true);
  expect(html).toContain('data-queued-follow-up-id="queued"');
  expect(html).not.toContain('aria-busy="true"');
  expect(html).not.toContain("Saved request");
});

test("without live input, Enter queues the message", () => {
  const html = renderQueue(false);
  expect(html).toMatch(/<kbd[^>]*aria-label="Enter"[^>]*>.*?<\/kbd><\/span> to queue/);
  const textbox = html.match(/<div[^>]*role="textbox"[^>]*>/)?.[0];
  expect(textbox).toContain('aria-description="Enter to queue"');
  expect(html).not.toContain("↵ to queue");
  expect(renderQueue(true)).not.toContain(" to queue");
});

test("the accessible shortcut hint distinguishes live steering from queueing", () => {
  const html = renderQueue(false, "", false, () => {});
  const textbox = html.match(/<div[^>]*role="textbox"[^>]*>/)?.[0];
  expect(textbox).toMatch(/aria-description="Enter to steer, (Command|Ctrl)\+Enter to queue"/);
});
