import { Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ChatPanel } from "./chat-panel";
import type { QueuedFollowUp } from "./message-types";

// The host owns the live draft, as the dashboard does, and passes it back as the composer value.
const QueuedEditHost = () => {
  const [draft, setDraft] = useState("");
  const [queued, setQueued] = useState<QueuedFollowUp[]>([
    { id: "queued-1", prompt: "Run the validation suite next.", position: 1 },
  ]);
  return (
    <div style={{ height: "32rem", width: "100%", maxWidth: "40rem", display: "flex", flexDirection: "column" }}>
      <div style={{ flex: "1", minHeight: 0 }}>
        <ChatPanel
          messages={[]}
          streaming
          emptyStateTitle="Agent is working"
          emptyStateDescription="New messages wait in the queue."
          chatInputPlaceholder="Reply to the agent..."
          chatInputDefaultValue={draft}
          onChatInputChange={setDraft}
          queuedFollowUps={queued}
          onQueuedFollowUpUpdate={(itemId, prompt) =>
            setQueued((items) => items.map((item) => (item.id === itemId ? { ...item, prompt } : item)))
          }
          onQueuedFollowUpRemove={(itemId) => setQueued((items) => items.filter((item) => item.id !== itemId))}
        />
      </div>
      <Text textStyle="label/S/regular" color="fg.subtle">
        Stored draft: {draft || "(empty)"}
      </Text>
    </div>
  );
};
const meta = {
  title: "UI V1/Design system/Patterns/Chat/Queued follow-up edit",
  component: QueuedEditHost,
} satisfies CanvasMeta<typeof QueuedEditHost>;
export default meta;
export const EditingSurface: CanvasFrame<typeof meta> = {
  id: "patterns-chat-queued-follow-up-edit--editing-surface",
};
export const KeepDraftAfterQueuedEdit: CanvasFrame<typeof meta> = {
  id: "patterns-chat-queued-follow-up-edit--keep-draft-after-queued-edit",
};
export const KeepMatchingDraftAfterQueuedEdit: CanvasFrame<typeof meta> = {
  id: "patterns-chat-queued-follow-up-edit--keep-matching-draft-after-queued-edit",
};
