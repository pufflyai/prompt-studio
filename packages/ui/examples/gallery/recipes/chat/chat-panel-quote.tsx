import { Box, Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatPanel, type ChatPanelProps } from "@/components/chat-ui/components/chat-panel";
import type { SessionMessage } from "@/components/chat-ui/components/message-types";
import { createExamples } from "../../create-examples";

const messages: SessionMessage[] = [
  {
    id: "question",
    role: "user",
    createdAt: Date.parse("2026-12-28T09:00:00.000Z"),
    parts: [{ type: "text", text: "Is the release ready?" }],
  },
  {
    id: "answer",
    role: "assistant",
    createdAt: Date.parse("2026-12-28T09:01:00.000Z"),
    parts: [
      {
        type: "text",
        text: "Every check passed.\n\nThe Windows installer is still **unsigned**.\n\n- Ask Sam for the certificate.\n- Run the installer check again.\n\nChanged `src/app.ts` and [the release notes](docs/release.md), as asked.\n\n| File | State |\n| --- | --- |\n| Installer | Unsigned |\n\n```sh\nbun install\n\n\nbun run sign\n```",
      },
    ],
  },
];

const meta = {
  component: ChatPanel,
  args: {
    messages,
    emptyStateTitle: "No messages",
    emptyStateDescription: "Send a message to start.",
    chatInputPlaceholder: "Reply to the agent",
    onSubmitMessage: () => undefined,
    linkHandler: { resolveHref: ({ source }) => `/projects/demo/workspace?document=${source}`, open: () => undefined },
  },
  render: (args) => (
    <Box h="var(--gallery-viewport)">
      <ChatPanel {...args} />
    </Box>
  ),
} satisfies CanvasMeta<typeof ChatPanel>;
type Story = CanvasFrame<typeof meta>;

export const EmptyDraft: Story = { id: "chat-chatpanel-quote--empty-draft" };
export const StartedDraft: Story = {
  id: "chat-chatpanel-quote--started-draft",
  args: { chatInputDefaultValue: "Two questions." },
};
export const LockedComposer: Story = {
  id: "chat-chatpanel-quote--locked-composer",
  args: { inputDisabled: true },
};

const LockingChat = (props: ChatPanelProps) => {
  const [locked, setLocked] = useState(false);
  return (
    <Box h="var(--gallery-viewport)">
      <Button
        position="absolute"
        zIndex="3"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setLocked(!locked)}
      >
        {locked ? "Unlock composer" : "Lock composer"}
      </Button>
      <ChatPanel {...props} inputDisabled={locked} />
    </Box>
  );
};
/** A question can arrive while text is selected. */
export const LockWhileSelected: Story = {
  id: "chat-chatpanel-quote--lock-while-selected",
  render: (args) => <LockingChat {...args} />,
};

export const ChatPanelQuoteExamples = createExamples(meta, {
  EmptyDraft,
  StartedDraft,
  LockedComposer,
  LockWhileSelected,
});
