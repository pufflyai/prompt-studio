/** @jsxImportSource @emotion/react */

import {
  Alert,
  Button,
  ChatComposer,
  type ChatMessage,
  ChatMessageList,
  ChatQueue,
  EmptyState,
  Skeleton,
} from "@pstdio/ui-core/components";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatPreviewRequest } from "./chat-preview-request";
import { WorkspaceBar } from "./chat-session-controls";
import { conversation, fixtureFiles } from "./chat-transcript";
import { stack } from "./layout";
import { defaultModelSettings, SampleModelControls, type SampleModelSettings } from "./model-controls";

export const chatExamples = [
  "Conversation",
  "First open",
  "Streaming",
  "Working",
  "Queued follow-ups",
  "Prompt history",
  "Approval",
  "Question",
  "Send failure",
  "Delayed transcript",
  "Read-only history",
] as const;

export type ChatExample = (typeof chatExamples)[number];

interface PreviewPrompt {
  id: string;
  kind: "user";
  text: string;
  files: string[];
  createdAt: number;
  settings?: SampleModelSettings;
}

interface PreviewSession {
  messages: ChatMessage[];
  active?: PreviewPrompt;
  queued: PreviewPrompt[];
}

const reply = [
  "**Preview response**",
  "\n\nCheck keyboard focus and contrast in each theme before publishing.",
  " The release-note edits are ready for a final pass.",
];
const draftPrompt = "Summarize the remaining risks";

const previewPrompt = (id: string, text: string): PreviewPrompt => ({
  id,
  kind: "user",
  text,
  files: [],
  createdAt: Date.now(),
});

const initialSession = (example: ChatExample, longHistory: boolean): PreviewSession => {
  const historicalTurns = longHistory
    ? Array.from({ length: 240 }, (_, index): ChatMessage[] => [
        { kind: "user", text: `Check build ${index + 1}` },
        { kind: "assistant", text: `Build ${index + 1} passed.` },
      ]).flat()
    : [];
  const messages = example === "First open" ? [] : [...historicalTurns, ...conversation(Date.now())];
  const active =
    example === "Streaming" || example === "Working" || example === "Queued follow-ups"
      ? previewPrompt("initial-prompt", draftPrompt)
      : undefined;
  if (active) messages.push(active);
  return {
    active,
    messages,
    queued:
      example === "Queued follow-ups"
        ? [
            previewPrompt("check-links", "Check the links in the release notes."),
            previewPrompt("review-handoff", "Add keyboard focus checks to the package handoff."),
          ]
        : [],
  };
};

const advance = (session: PreviewSession, response?: string): PreviewSession => {
  const [active, ...queued] = session.queued;
  const messages = [...session.messages];
  if (response) messages.push({ kind: "assistant", text: response, createdAt: Date.now() });
  if (active) messages.push(active);
  return { messages, active, queued };
};

const PreviewTranscript = ({
  loading,
  linkedSession,
  messages,
  pending,
  showPendingPlaceholder,
  narrow,
  held,
  onLoad,
  onLinkedSessionChange,
}: {
  loading: boolean;
  linkedSession: boolean;
  messages: ChatMessage[];
  pending: boolean;
  showPendingPlaceholder: boolean;
  narrow: boolean;
  held: boolean;
  onLoad: () => void;
  onLinkedSessionChange: (open: boolean) => void;
}) => {
  if (loading) {
    return (
      <EmptyState>
        <div css={[stack, { inlineSize: "min(80%, 24rem)" }]}>
          <Skeleton />
          <Skeleton />
        </div>
        <span role="status">Loading conversation…</span>
        <Button
          onClick={async () => {
            await new Promise((resolve) => setTimeout(resolve, 500));
            onLoad();
          }}
        >
          Load transcript
        </Button>
      </EmptyState>
    );
  }
  if (!messages.length) return <EmptyState>Start a conversation</EmptyState>;
  return (
    <div css={{ display: "grid", minBlockSize: 0 }}>
      <div hidden={linkedSession} css={{ "&:not([hidden])": { display: "grid", minBlockSize: 0 } }}>
        <ChatMessageList
          messages={messages}
          pending={pending}
          showPendingPlaceholder={showPendingPlaceholder}
          outline={narrow ? "compact" : true}
          pendingLabel={held ? "Reviewing workspace changes…" : "Preparing a preview response…"}
          onOpenSession={() => onLinkedSessionChange(true)}
        />
      </div>
      {linkedSession && (
        <EmptyState>
          <strong>Accessibility review</strong>
          <span>Keyboard navigation and focus checks passed.</span>
          <Button onClick={() => onLinkedSessionChange(false)}>Return to conversation</Button>
        </EmptyState>
      )}
    </div>
  );
};

export const Chat = ({
  example,
  longHistory = false,
  narrow = false,
}: {
  example: ChatExample;
  longHistory?: boolean;
  narrow?: boolean;
}) => {
  const [editing, setEditing] = useState<string>();
  const draftInput = useRef<HTMLTextAreaElement>(null);
  const [model, setModel] = useState(defaultModelSettings);
  const [session, setSession] = useState(() => initialSession(example, longHistory));
  const request = example === "Question" ? "question" : "approval";
  const startsWithRequest = example === "Approval" || example === "Question";
  const [requestOpen, setRequestOpen] = useState(startsWithRequest);
  const [draft, setDraft] = useState(
    ["Conversation", "Send failure", "Queued follow-ups"].includes(example) || startsWithRequest ? draftPrompt : "",
  );
  const [hold, setHold] = useState(example === "Working" || example === "Queued follow-ups");
  const [loading, setLoading] = useState(example === "Delayed transcript");
  const [linkedSession, setLinkedSession] = useState(false);
  const [partial, setPartial] = useState<{ id: string; text: string }>();
  const failNextSend = useRef(example === "Send failure");
  const nextId = useRef(0);
  const { active, queued, messages } = session;
  const latestQueue = useRef(queued);
  useLayoutEffect(() => {
    latestQueue.current = queued;
  }, [queued]);
  const pending = Boolean(active);
  const readOnly = example === "Read-only history";
  const streamText = active && partial?.id === active.id ? partial.text : undefined;
  const displayedMessages: ChatMessage[] = streamText
    ? [...messages, { kind: "assistant", text: streamText }]
    : messages;
  const history = [
    ...new Set(
      messages.toReversed().flatMap((message) => (message.kind === "user" && message.text ? [message.text] : [])),
    ),
  ].slice(0, 8);

  useEffect(() => {
    if (!active || hold) return;
    let shown = 0;
    const timer = window.setInterval(() => {
      shown += 1;
      if (shown <= reply.length) {
        setPartial({ id: active.id, text: reply.slice(0, shown).join("") });
      } else {
        window.clearInterval(timer);
        setSession((current) => (current.active?.id === active.id ? advance(current, reply.join("")) : current));
      }
    }, 420);
    return () => window.clearInterval(timer);
  }, [active, hold]);

  const enqueue = (text: string, files: string[], uploads: File[], settings = defaultModelSettings) => {
    const prompt = {
      ...previewPrompt(`prompt-${nextId.current++}`, text),
      files: [...files, ...uploads.map(({ name }) => name)],
      settings,
    };
    setSession((current) =>
      current.active
        ? { ...current, queued: [...current.queued, prompt] }
        : { ...current, active: prompt, messages: [...current.messages, prompt] },
    );
  };

  const send = async (text: string, files: string[], uploads: File[]) => {
    await new Promise((resolve) => setTimeout(resolve, 180));
    if (failNextSend.current || text === "offline") {
      failNextSend.current = false;
      throw new Error("The agent is offline. Try again.");
    }
    enqueue(text, files, uploads, model);
  };

  return (
    <article
      aria-label="Release conversation"
      css={{
        display: "grid",
        gridTemplateRows: "minmax(0, 1fr) auto",
        inlineSize: "100%",
        maxInlineSize: narrow ? "26rem" : undefined,
        minInlineSize: 0,
        blockSize: "var(--pstdio-chat-height)",
        overflow: "hidden",
        borderRadius: "var(--ui-radius)",
        border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
        backgroundColor: "var(--ui-background)",
      }}
    >
      <PreviewTranscript
        loading={loading}
        linkedSession={linkedSession}
        messages={displayedMessages}
        pending={pending}
        showPendingPlaceholder={pending && !streamText}
        narrow={narrow}
        held={hold}
        onLoad={() => setLoading(false)}
        onLinkedSessionChange={setLinkedSession}
      />
      <div hidden={loading || linkedSession}>
        {readOnly && <Alert tone="info">This conversation is read-only.</Alert>}
        {requestOpen && (
          <ChatPreviewRequest
            kind={request}
            onResolve={(response) => {
              setSession((current) => ({
                ...current,
                messages: [...current.messages, { kind: "assistant", createdAt: Date.now(), text: response }],
              }));
              setRequestOpen(false);
            }}
          />
        )}
        {!readOnly && (
          <div hidden={requestOpen}>
            {hold && pending && (
              <Alert tone="info" end={<Button onClick={() => setHold(false)}>Continue run</Button>}>
                Agent is working
              </Alert>
            )}
            <ChatQueue
              messages={queued}
              editingId={editing}
              onEditingChange={setEditing}
              onFocusDraft={() => draftInput.current?.focus()}
              availableFiles={fixtureFiles}
              allowLocalFiles
              sessionControls={(settings, onChange, disabled) => (
                <SampleModelControls value={settings ?? defaultModelSettings} onChange={onChange} disabled={disabled} />
              )}
              onEdit={async (id, text, files, uploads, settings) => {
                const before = queued.find((message) => message.id === id);
                await new Promise((resolve) => setTimeout(resolve, 350));
                if (!before || latestQueue.current.find((message) => message.id === id) !== before) {
                  throw new Error("The queued message changed. Review your edit before sending it again.");
                }
                setSession((current) => ({
                  ...current,
                  queued: current.queued.map((message) =>
                    message.id === id
                      ? { ...message, text, files: [...files, ...uploads.map(({ name }) => name)], settings }
                      : message,
                  ),
                }));
              }}
              onRemove={(id) =>
                setSession((current) => ({
                  ...current,
                  queued: current.queued.filter((message) => message.id !== id),
                }))
              }
              onCreate={enqueue}
            />
            {editing && (
              <Button
                type="button"
                className="pstdio-action-quiet"
                aria-label="Return to chat draft"
                onClick={() => {
                  setEditing(undefined);
                  requestAnimationFrame(() => draftInput.current?.focus());
                }}
              >
                <span css={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {draft || "Draft message"}
                </span>
              </Button>
            )}
            <div hidden={editing !== undefined}>
              <ChatComposer
                inputRef={draftInput}
                draft={draft}
                onDraftChange={setDraft}
                initialFiles={example === "Conversation" || startsWithRequest ? [fixtureFiles[0]] : []}
                availableFiles={fixtureFiles}
                promptHistory={history}
                sessionControls={<SampleModelControls value={model} onChange={setModel} />}
                workspaceControls={<WorkspaceBar />}
                pending={pending}
                allowLocalFiles
                allowQueue
                onStop={() => {
                  setHold(false);
                  setSession((current) => advance(current, "Run stopped."));
                }}
                onSend={send}
              />
            </div>
          </div>
        )}
      </div>
    </article>
  );
};
