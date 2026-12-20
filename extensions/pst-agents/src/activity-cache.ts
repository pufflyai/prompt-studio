import type { ExtensionContextBase, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import type { AgentRun } from "./run-schema";

type Session = Awaited<ReturnType<ExtensionContextBase["sessions"]["get"]>>;
export type Preview = NonNullable<AgentRun["routineReply"]> & { opening?: AgentRun["opening"] };

interface CachedReply {
  answer: Preview | null;
  confirmed: boolean;
  version: string;
  retryAt: number;
  cursor?: string;
}
const previews = new Map<string, CachedReply>();
const pending = new Map<string, Promise<Preview | null>>();

export function previewIdentity(
  ctx: ExtensionContextBase,
  run: AgentRun,
  receipt: SessionSubmissionReceipt,
  session: Session | undefined,
) {
  if (!session?.updatedAt) return;
  const key = JSON.stringify([
    ctx.projectId,
    run.agentId,
    run.id,
    receipt.sessionId,
    receipt.requestId,
    receipt.assistantMessageIds,
  ]);
  // The text digest alone misses tool placement and edits to older turns.
  const version = JSON.stringify([
    session.sessionFileId,
    session.updatedAt,
    session.changePositions,
    session.lastRequestEnded,
  ]);
  const cached = previews.get(key);
  return { key, version, cached, sessionId: receipt.sessionId };
}

type Identity = NonNullable<ReturnType<typeof previewIdentity>>;

// A continuation is bound to the checkpoint by the host. A metadata-only
// update leaves it usable. An edited checkpoint rejects the old cursor.
export function checkpointReader(ctx: ExtensionContextBase) {
  const checks = new Map<string, Promise<{ cursor?: string } | null>>();
  async function check(sessionId: string, cursor?: string) {
    try {
      const page = await ctx.sessions.history.read({ sessionId, cursor, limit: 1, maxBytes: 4096 });
      if (page.coverage === "unavailable") return null;
      return { cursor: page.nextCursor ?? undefined };
    } catch {
      return null;
    }
  }
  return (sessionId: string, cursor?: string) => {
    const key = JSON.stringify([sessionId, cursor]);
    const reading = checks.get(key) ?? check(sessionId, cursor);
    checks.set(key, reading);
    return reading;
  };
}

export async function savedPreview(identity: Identity, check: ReturnType<typeof checkpointReader>) {
  const { cached, version, sessionId } = identity;
  if (!cached) return;
  if (cached.version === version) return cached;
  if (!cached.confirmed || !cached.cursor || !(await check(sessionId, cached.cursor))) return;
  if (previews.get(identity.key) === cached) cached.version = version;
  return cached;
}

export function provisionalReply(identity?: Identity) {
  if (!identity || identity.cached?.version !== identity.version || identity.cached.confirmed) return;
  return identity.cached.answer;
}

export function storePreview(identity: Identity, answer: Preview | null, confirmed: boolean, cursor?: string) {
  previews.set(identity.key, { answer, version: identity.version, retryAt: Date.now() + 30_000, confirmed, cursor });
  if (previews.size > 256) previews.delete(previews.keys().next().value!);
}

export function sharePreview(identity: Identity, read: () => Promise<Preview | null>) {
  const key = JSON.stringify([identity.key, identity.version]);
  const reading =
    pending.get(key) ??
    read().finally(() => {
      pending.delete(key);
    });
  pending.set(key, reading);
  return reading;
}
