import type {
  ApprovalRequest,
  ChatDraft,
  ChatRendererEvent,
  ChatRendererSnapshot,
  CommandContext,
} from "@pstdio/sdk/extensions";
import { diagnosticChatFrames } from "./chat-stream-diagnostics";
import type { SuggestedReply } from "./suggested-reply";

export type ChatWatchUpdate =
  | { turnIdle: boolean }
  | { suggestedReply: SuggestedReply | null }
  | { snapshot: ChatRendererSnapshot }
  | { recoverDraft: ChatDraft }
  | { patch: Extract<ChatRendererEvent, { patch: unknown }>["patch"] };

/** Snapshot fields that older hosts reject. A renderer names the ones it accepts. */
export interface RendererSupport {
  supportsTurnIdle?: boolean;
  supportsSuggestedReply?: boolean;
}

export const approvalSnapshot = (approval?: ApprovalRequest): ChatRendererSnapshot["approval"] => {
  if (!approval) return null;
  // Name what the tool will do, so the person can judge the request before allowing it.
  // The tool call in the transcript keeps the full command; a long one would push the form off screen.
  const input = (approval.toolInput as { command?: unknown } | null)?.command;
  const command = typeof input === "string" ? input.trim() : "";
  const shown = command.length > 200 ? `${command.slice(0, 200)}…` : command;
  return {
    id: approval.id,
    title: shown ? `Allow ${approval.toolName} to run: ${shown}` : `Allow ${approval.toolName}?`,
    choices: [
      { id: "approve", label: "Allow" },
      { id: "deny", label: "Deny" },
    ],
  };
};

const writeFrames = async (ctx: CommandContext, id: string, revision: number, event: ChatWatchUpdate) => {
  if (ctx.signal.aborted) return;
  // The pinned SDK predates this fixed-size snapshot. Only send it to renderers that accept it.
  if ("turnIdle" in event) return ctx.stream.write({ revision, snapshot: { turnIdle: event.turnIdle } });
  if ("suggestedReply" in event)
    return ctx.stream.write({
      revision,
      snapshot: { suggestedReply: event.suggestedReply && { ...event.suggestedReply } },
    });
  for (const frame of diagnosticChatFrames(id, { revision, ...event })) {
    if (ctx.signal.aborted) return;
    await ctx.stream.write(JSON.parse(JSON.stringify(frame)));
  }
};

/** Sends one conversation's updates in order, numbered as they leave. */
export const createFrameWriter = (ctx: CommandContext, id: string, onFailure: (error: unknown) => void) => {
  let revision = 0;
  let writes = Promise.resolve();
  const send = (event: ChatWatchUpdate) => writeFrames(ctx, id, revision++, event);
  const enqueue = (next: () => Promise<unknown>) => {
    writes = writes.then(next).then(() => {});
    // Own a rejected write while other public stream callbacks are pending.
    void writes.catch(onFailure);
    return writes;
  };
  return { send, enqueue, write: (event: ChatWatchUpdate) => enqueue(() => send(event)), settled: () => writes };
};
