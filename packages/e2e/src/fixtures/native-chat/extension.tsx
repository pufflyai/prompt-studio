import {
  type ChatDraft,
  type ChatRendererAction,
  type ChatRendererEvent,
  type ChatRendererSnapshot,
  defineCommand,
  defineExtension,
  definePage,
  definePlacement,
  defineView,
  type JsonObject,
  type SessionMessage,
  streamOf,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Chat, type ChatProps } from "@pstdio/sdk/extensions/components";

const fixtureDecision = (id: string) => ({
  id,
  actions: [
    { id: "skip", label: "Skip", variant: "ghost" as const },
    { id: "continue", label: "Cancel", variant: "subtle" as const },
    { id: "approve", label: "Approve native decision", variant: "primary" as const },
  ],
});
const fixturePresentation = (action: ChatRendererAction) => {
  if (action.type === "decision") return { snapshot: { decision: null } };
  if (action.type === "operation" && ["decisions", "refresh-decisions"].includes(action.id))
    return { snapshot: { streaming: false, decisions: [fixtureDecision("plan-1"), fixtureDecision("goal-1")] } };
  if (action.type === "operation" && action.id === "reopen-decision")
    return { snapshot: { decision: fixtureDecision("goal-1") } };
  if (action.type === "operation" && action.id === "revise-decisions")
    return { snapshot: { decisions: [fixtureDecision("plan-2"), fixtureDecision("goal-1")] } };
  if (action.type === "operation" && action.id === "fork-history")
    return {
      snapshot: {
        streaming: true,
        fork: { disabledReason: null },
        messages: [
          { id: "completed-reply", role: "assistant", parts: [{ type: "text", text: "Completed earlier reply" }] },
          { id: "later-request", role: "user", parts: [{ type: "text", text: "Later work" }] },
          { id: "in-flight-reply", role: "assistant", parts: [{ type: "text", text: "Still working" }] },
        ] satisfies SessionMessage[],
      },
    };
  if (action.type === "operation" && action.id === "request-approval")
    return {
      snapshot: {
        approval: {
          id: "approval",
          title: "Allow this operation?",
          choices: [
            { id: "allow", label: "Allow operation" },
            { id: "deny", label: "Deny" },
          ],
        },
      },
    };
  if (action.type === "fork") {
    if (action.messageId !== "completed-reply") throw new Error("An unfinished reply cannot be forked.");
    return { snapshot: { notice: "Earlier reply forked while work continues" } };
  }
};

const fixtureHarnessId = "pstdio.workbench-fixture.harness.fake";
const initial: ChatRendererSnapshot = { messages: [], values: {}, controls: [] };
const watch = defineCommand({
  id: "watch",
  title: "Watch conversation",
  stream: streamOf<ChatRendererEvent & JsonObject>(),
  async run(ctx) {
    await ctx.stream.write({ revision: 0, snapshot: { notice: "Live stream connected" } });
    if (!ctx.signal.aborted)
      await new Promise<void>((done) => ctx.signal.addEventListener("abort", () => done(), { once: true }));
  },
});
const onAction: ChatProps["onAction"] = async (ctx, { action }) => {
  const fork = fixturePresentation(action);
  if (fork) return fork;
  if (action.type === "operation" && action.id === "queue")
    return {
      snapshot: {
        nativeLinks: true,
        nativeHarnessAccount: { controlId: "provider" },
        controls: [
          {
            id: "provider",
            name: "Provider",
            type: "harness",
            defaultValue: { harnessId: fixtureHarnessId },
            lockIdentity: true,
            preserveSettings: true,
            settingsMode: "resolved",
          },
        ],
        values: { provider: { harnessId: fixtureHarnessId, model: "A", params: { thinking: "A" } } },
        queuedFollowUps: [
          {
            id: "queue-item",
            prompt: "Saved queued prompt",
            revision: "saved-revision",
            model: "B",
            params: { thinking: "B" },
            values: { provider: { harnessId: fixtureHarnessId, model: "B", params: { thinking: "B" } } },
          },
        ],
        messages: [
          {
            id: "provider-links",
            role: "assistant",
            parts: [{ type: "text", text: "[Provider document](./provider.md)\n\n![Provider image](./provider.png)" }],
          },
        ],
      },
    };
  if (action.type === "openLink") return { snapshot: { notice: "Provider link opened" } };
  if (action.type === "queue") {
    const settings = action.values.provider;
    if (
      !settings ||
      typeof settings !== "object" ||
      Array.isArray(settings) ||
      !("harnessId" in settings) ||
      settings.model !== "B" ||
      settings.params?.thinking !== "B"
    )
      throw new Error("Queued request settings were replaced by the active conversation.");
    if (action.item.revision !== "saved-revision") throw new Error("The selected queue revision was lost.");
    return { snapshot: { notice: `Queue ${action.operation} kept B`, queuedFollowUps: [] } };
  }
  if (action.type === "operation" && action.id === "ask")
    return {
      snapshot: {
        messages: [
          {
            id: "question",
            role: "assistant",
            parts: [
              {
                type: "tool",
                tool: "question",
                callId: "question",
                status: "pending",
                state: {
                  input: { questions: [{ question: "Which validation?", options: ["Browser", "Native"] }] },
                },
              },
            ],
          },
        ],
      },
    };
  if (action.type === "submit" && action.questionResponse) {
    if (action.attachments.length) throw new Error("Question replies must not send draft files.");
    return { snapshot: { messages: [], notice: "Question answered" } };
  }
  if (action.type === "submit")
    return {
      snapshot: {
        messages: [{ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: action.text }] }],
      },
    };
  if (action.type === "approve") return { snapshot: { notice: "Operation approved", approval: null } };
  if (action.type === "upload") {
    const file = await ctx.storage.files.put({
      name: action.name,
      mimeType: action.mediaType,
      data: Uint8Array.from(atob(action.data), (character) => character.charCodeAt(0)),
    });
    return {
      attachment: {
        id: file.id,
        name: file.name,
        size: file.size,
        mediaType: file.mimeType ?? undefined,
        url: file.url,
      },
    };
  }
};
const conversation = defineView({
  id: "conversation",
  title: "Native conversation",
  body: {
    kind: "composed",
    render: () => (
      <Chat
        draftKey="compose"
        initial={initial}
        stream={watch.ref}
        query={async (ctx) => {
          // Uses the same project-scoped service as any independently installed extension.
          await ctx.sessions.query({ limit: 1 });
          return {
            messages: [{ id: "history", role: "assistant", parts: [{ type: "text", text: "Native transcript" }] }],
            operations: [
              { id: "ask", label: "Ask a question" },
              { id: "request-approval", label: "Request approval" },
              { id: "queue", label: "Show saved queue" },
              { id: "fork-history", label: "Show running replies" },
              { id: "decisions", label: "Show pending decisions" },
              { id: "refresh-decisions", label: "Refresh pending decisions" },
              { id: "reopen-decision", label: "Reopen goal decision" },
              { id: "revise-decisions", label: "Revise plan decision" },
            ],
            controls: [
              {
                id: "model",
                name: "Model",
                type: "selection",
                defaultValue: "small",
                options: [
                  { id: "small", name: "Small" },
                  { id: "large", name: "Large" },
                ],
              },
            ],
          };
        }}
        loadDraft={async (ctx, { draftKey }) => {
          const record = await ctx.storage.records.read(ctx.storage.records.id(draftKey));
          return record.exists ? (record.value as unknown as ChatDraft) : { text: "", attachments: [], values: {} };
        }}
        saveDraft={async (ctx, { draftKey, draft }) => {
          await ctx.storage.records.commit({
            operationId: ctx.storage.ids.create(),
            edits: [{ recordId: ctx.storage.records.id(draftKey), replace: JSON.parse(JSON.stringify(draft)) }],
          });
        }}
        resolveLink={async (_ctx, { candidate }) => {
          return candidate.source === "./provider.md"
            ? { href: "/provider-document", label: "Provider document" }
            : null;
        }}
        resolveImage={async (_ctx, { source }) => {
          return source === "./provider.png"
            ? "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1sAAAAASUVORK5CYII="
            : null;
        }}
        onAction={onAction}
      />
    ),
  },
});
const page = definePage({
  id: "chat",
  title: "Native conversation",
  path: "chat",
  mode: workbenchModes.project,
  view: conversation.ref,
});
const sidePanel = definePlacement({
  id: "side",
  mode: workbenchModes.project,
  region: "side",
  item: { kind: "view", view: conversation.ref, presence: "open" },
});
export default defineExtension({ commands: [watch], views: [conversation], pages: [page], placements: [sidePanel] });
