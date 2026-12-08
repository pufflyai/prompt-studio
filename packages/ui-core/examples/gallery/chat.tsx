/** @jsxImportSource @emotion/react */

import { ChatComposer, type ChatMessage, ChatMessageList, ChatRequest } from "@pstdio/ui-core/components";
import { useEffect, useState } from "react";
import { SampleSessionControls, WorkspaceBar } from "./chat-session-controls";
import { conversation, fixtureFiles } from "./chat-transcript";

export const Chat = ({ longHistory = false }: { longHistory?: boolean }) => {
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    longHistory
      ? [
          ...Array.from({ length: 240 }, (_, index): ChatMessage[] => [
            { kind: "user", text: `Check build ${index + 1}` },
            { kind: "assistant", text: `Build ${index + 1} passed.` },
          ]).flat(),
          ...conversation,
        ]
      : conversation,
  );
  const [draft, setDraft] = useState("Summarize the remaining risks");
  const [pending, setPending] = useState(false);
  const [request, setRequest] = useState(false);
  const [queued, setQueued] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      setMessages((items) => [
        ...items,
        {
          kind: "assistant",
          text: "**Preview response**\n\nCheck keyboard focus and contrast in each theme before publishing. The release-note edits are ready for a final pass.",
        },
      ]);
      setPending(false);
      setRequest(true);
      setQueued(false);
    }, 750);
    return () => window.clearTimeout(timer);
  }, [pending]);

  return (
    <article
      aria-label="Release conversation"
      css={{
        display: "grid",
        gridTemplateRows: "minmax(0, 1fr) auto",
        minInlineSize: 0,
        blockSize: "var(--pstdio-chat-height)",
        overflow: "hidden",
        borderRadius: "var(--ui-radius)",
        border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
        backgroundColor: "var(--ui-background)",
      }}
    >
      <ChatMessageList messages={messages} pending={pending} pendingLabel="Preparing a preview response…" />
      <div>
        {request && (
          <ChatRequest
            title="Publish the release notes?"
            actions={[
              { value: "approve", label: "Approve" },
              { value: "decline", label: "Decline" },
            ]}
            onRespond={(action) => {
              setMessages((items) => [
                ...items,
                {
                  kind: "assistant",
                  text: action === "approve" ? "Approved for publication." : "Publication declined.",
                },
              ]);
              setRequest(false);
            }}
          />
        )}
        {queued && <output>Follow-up queued</output>}
        <ChatComposer
          draft={draft}
          onDraftChange={setDraft}
          initialFiles={[fixtureFiles[0]]}
          availableFiles={fixtureFiles}
          sessionControls={<SampleSessionControls />}
          workspaceControls={<WorkspaceBar />}
          pending={pending}
          allowLocalFiles
          allowQueue
          onStop={() => setPending(false)}
          onSend={(text, files, uploads) => {
            if (text === "offline") throw new Error("The agent is offline. Try again.");
            setMessages((items) => [
              ...items,
              { kind: "user", text, files: [...files, ...uploads.map(({ name }) => name)] },
            ]);
            if (pending) setQueued(true);
            setPending(true);
          }}
        />
      </div>
    </article>
  );
};
