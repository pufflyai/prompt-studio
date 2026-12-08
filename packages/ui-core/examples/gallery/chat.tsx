/** @jsxImportSource @emotion/react */

import { ChatComposer, type ChatMessage, ChatMessageList, ChatRequest } from "@pstdio/ui-core/components";
import { useEffect, useState } from "react";
import { WorkspaceBar } from "./chat-session-controls";
import { conversation, fixtureFiles } from "./chat-transcript";
import { SampleModelControls } from "./model-controls";

interface PreviewPrompt {
  kind: "user";
  text: string;
  files: string[];
  createdAt: number;
}

interface PreviewSession {
  messages: ChatMessage[];
  active?: PreviewPrompt;
  queued: PreviewPrompt[];
}

const advance = (session: PreviewSession, reply?: string): PreviewSession => {
  const [active, ...queued] = session.queued;
  const messages = [...session.messages];
  if (reply) messages.push({ kind: "assistant", text: reply, createdAt: Date.now() });
  if (active) messages.push(active);
  return { messages, active, queued };
};

export const Chat = ({ longHistory = false }: { longHistory?: boolean }) => {
  const [session, setSession] = useState<PreviewSession>(() => ({
    queued: [],
    messages: longHistory
      ? [
          ...Array.from({ length: 240 }, (_, index): ChatMessage[] => [
            { kind: "user", text: `Check build ${index + 1}` },
            { kind: "assistant", text: `Build ${index + 1} passed.` },
          ]).flat(),
          ...conversation(Date.now()),
        ]
      : conversation(Date.now()),
  }));
  const [draft, setDraft] = useState("Summarize the remaining risks");
  const [request, setRequest] = useState(false);
  const { active, queued, messages } = session;
  const pending = Boolean(active);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => {
      setSession((current) =>
        advance(
          current,
          "**Preview response**\n\nCheck keyboard focus and contrast in each theme before publishing. The release-note edits are ready for a final pass.",
        ),
      );
      setRequest(true);
    }, 750);
    return () => window.clearTimeout(timer);
  }, [active]);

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
              setSession((current) => ({
                ...current,
                messages: [
                  ...current.messages,
                  {
                    kind: "assistant",
                    createdAt: Date.now(),
                    text: action === "approve" ? "Approved for publication." : "Publication declined.",
                  },
                ],
              }));
              setRequest(false);
            }}
          />
        )}
        {queued.length > 0 && <output>{queued.length} queued</output>}
        <ChatComposer
          draft={draft}
          onDraftChange={setDraft}
          initialFiles={[fixtureFiles[0]]}
          availableFiles={fixtureFiles}
          sessionControls={<SampleModelControls />}
          workspaceControls={<WorkspaceBar />}
          pending={pending}
          allowLocalFiles
          allowQueue
          onStop={() => setSession((current) => advance(current))}
          onSend={(text, files, uploads) => {
            if (text === "offline") throw new Error("The agent is offline. Try again.");
            const prompt: PreviewPrompt = {
              kind: "user",
              text,
              files: [...files, ...uploads.map(({ name }) => name)],
              createdAt: Date.now(),
            };
            setSession((current) =>
              current.active
                ? { ...current, queued: [...current.queued, prompt] }
                : { ...current, active: prompt, messages: [...current.messages, prompt] },
            );
          }}
        />
      </div>
    </article>
  );
};
