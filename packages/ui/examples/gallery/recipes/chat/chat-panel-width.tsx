import { Box, Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatPanel } from "@/components/chat-ui/components/chat-panel";
import { ChatSkeleton } from "@/components/chat-ui/components/chat-skeleton";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import { ChatWorkspaceHub } from "@/components/chat-ui/components/workspace-hub";
import { createExamples } from "../../create-examples";

const messages: SessionMessage[] = [
  {
    id: "prompt",
    role: "user",
    sender: { type: "user", id: "local", name: "Local user" },
    parts: [{ type: "text", text: "Review the release checks." }],
  },
  {
    id: "response",
    role: "assistant",
    parts: [
      {
        type: "text",
        text: Array.from(
          { length: 24 },
          (_, index) => `Check ${index + 1}: Review service health, errors, timing, and remaining work.`,
        ).join("\n\n"),
      },
    ],
  },
];
const meta: CanvasMeta<typeof ChatPanel> = {
  component: ChatPanel,
  fullscreen: true,
  args: {
    messages,
    emptyStateTitle: "No messages yet",
    emptyStateDescription: "Send a message to start this session.",
    chatInputPlaceholder: "Type a message...",
    workspaceHub: (
      <ChatWorkspaceHub
        workspaceControl={
          <Button size="xs" variant="ghost">
            Release checks
          </Button>
        }
        additions={0}
        deletions={0}
      />
    ),
    queuedFollowUps: [{ id: "queued", prompt: "Prepare the release notes.", position: 1 }],
  },
};
type Story = CanvasFrame<typeof ChatPanel>;
export const WidePane: Story = {
  id: "patterns-chat-chat-panel-width--wide-pane",
  render: (args) => (
    <Box w="1200px" maxW="full" h="680px" bg="bg">
      <ChatPanel {...args} />
    </Box>
  ),
};
export const NarrowPane: Story = {
  args: {
    messages: Array.from({ length: 12 }, (_, index): SessionMessage[] => [
      { id: `check-${index}`, role: "user", parts: [{ type: "text", text: `Review release check ${index + 1}.` }] },
      {
        id: `result-${index}`,
        role: "assistant",
        parts: [
          { type: "text", text: `Check ${index + 1} passed. The service is responding and error rates are stable.` },
        ],
      },
    ]).flat(),
  },
  description:
    "The turn marks fit in the left margin. Hover or focus a mark to expand the list and preview that turn. Click or tap to jump there.",
  id: "patterns-chat-chat-panel-width--narrow-pane",
  render: (args) => (
    <Box w="420px" maxW="full" h="680px" bg="bg">
      <ChatPanel {...args} />
    </Box>
  ),
};
export const EmptyWidePane: Story = {
  id: "patterns-chat-chat-panel-width--empty-wide-pane",
  ...WidePane,
  args: { messages: [], queuedFollowUps: [] },
};

export const LoadingWidePane: Story = {
  ...WidePane,
  args: { messages: [], queuedFollowUps: [], loading: true, loaderComponent: <ChatSkeleton /> },
};

const outlineMessages: SessionMessage[] = Array.from({ length: 240 }, (_, index) => [
  {
    id: `q-${index}`,
    role: "user" as const,
    ...(index === 0 || index === 239 ? { createdAt: Date.UTC(2026, 10, 25, 13, 31) } : {}),
    ...(index === 0 ? { sender: { type: "session" as const, id: "release-checks", name: "Release checks" } } : {}),
    ...(index === 239 ? { sender: { type: "user" as const, id: "alex", name: "Alex" } } : {}),
    parts: [{ type: "text" as const, text: `Check build ${index + 1}` }],
  },
  {
    id: `a-${index}`,
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: `Build ${index + 1} passed.` }],
  },
]).flat();

const pollingMessages = Array.from({ length: 2 }, (_, index): SessionMessage[] => [
  {
    id: `poll-${index}`,
    role: "user",
    sender: { type: "session", id: "release-checks", name: "Release checks", requestId: `request-${index}` },
    parts: [{ type: "text", text: "Check for available work." }],
  },
  {
    id: `error-${index}`,
    role: "system",
    parts: [{ type: "error", errorType: "other", message: "Usage limit reached." }],
  },
]).flat();

export const ConversationOutline: Story = {
  description:
    "The marks scale with the text and keep their vertical spacing when the outline expands. A wide panel fits more turns by bringing the marks closer together in long conversations. Compact avatars sit in the action tray. Activate a session avatar to open its conversation. Arrow keys, Home, End and Tab move focus across virtualized turns, and Enter selects a turn. In a narrow panel, the outline widens over the transcript. Hover or focus a mark to preview that turn.",
  render: (args) => {
    const [wide, setWide] = useState(true);
    const [polling, setPolling] = useState(false);
    const [visibleIds, setVisibleIds] = useState<string[]>([]);
    const [openedSession, setOpenedSession] = useState<string>();
    return (
      <Box w={wide ? "60rem" : "30rem"} h="30rem">
        <Button size="xs" onClick={() => setWide(!wide)}>
          Resize conversation
        </Button>
        <Button size="xs" onClick={() => setPolling(!polling)}>
          {polling ? "Show build checks" : "Show repeated prompts"}
        </Button>
        {openedSession ? <output aria-label="Opened session">{openedSession}</output> : null}
        {polling && (
          <output hidden data-testid="visible-message-ids">
            {visibleIds.join(" ")}
          </output>
        )}
        <ChatPanel
          {...args}
          linkHandler={{ open: () => {}, resolveHref: () => null, openSession: setOpenedSession }}
          conversationKey={polling ? "polls" : "builds"}
          messages={polling ? pollingMessages : outlineMessages}
          onVisibleMessageIdsChange={polling ? setVisibleIds : undefined}
          hideComposer
        />
      </Box>
    );
  },
};

export const ChatPanelWidthExamples = createExamples(meta, {
  WidePane,
  NarrowPane,
  EmptyWidePane,
  LoadingWidePane,
  ConversationOutline,
});
