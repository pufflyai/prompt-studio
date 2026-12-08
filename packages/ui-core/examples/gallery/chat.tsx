/** @jsxImportSource @emotion/react */

import { ChatComposer, type ChatMessage, ChatMessageList } from "@pstdio/ui-core/components";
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
      <ChatComposer
        draft={draft}
        onDraftChange={setDraft}
        initialFiles={[fixtureFiles[0]]}
        availableFiles={fixtureFiles}
        sessionControls={<SampleSessionControls />}
        workspaceControls={<WorkspaceBar />}
        pending={pending}
        onStop={() => setPending(false)}
        onSend={(text, files) => {
          setMessages((items) => [...items, { kind: "user", text, files }]);
          setPending(true);
        }}
      />
    </article>
  );
};
