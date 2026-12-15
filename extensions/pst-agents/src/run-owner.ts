import type { ExtensionContextBase, StorageRecord } from "@pstdio/sdk/extensions";
import { type Agent, requireProfileGeneration } from "./profiles";
import { type AgentRun, runSchema } from "./run-schema";
import { hash, requireSaved } from "./storage";

export class WakeAdmissionOwnerMismatch extends Error {}

// The host scopes its submission keys to the current account, even for local projects.
export async function currentAdmissionOwner(ctx: ExtensionContextBase) {
  const { login, signInRequired } = await ctx.account.status();
  if (signInRequired) throw new WakeAdmissionOwnerMismatch("Sign in to the original account to recover this wake.");
  return hash(login ? JSON.stringify([login.managerOrigin, login.accountId]) : "local");
}

export async function requireAdmissionOwner(ctx: ExtensionContextBase, run: AgentRun) {
  if (run.triggerKind !== "scheduled" || (run.requestId && run.sessionId)) return;
  if (run.admissionOwner !== (await currentAdmissionOwner(ctx))) {
    throw new WakeAdmissionOwnerMismatch("Return to the original account or sign-in state to recover this wake.");
  }
}

export function requireScheduledSnapshot(run: AgentRun, agent: Agent) {
  requireProfileGeneration(run.profileGeneration, agent);
  if (
    run.configRevision !== agent.configRevision ||
    run.identityRevision !== agent.identityRevision ||
    run.memoryRevision !== agent.memoryRevision ||
    run.learningPolicyRevision !== agent.learningPolicyRevision
  ) {
    const error = new Error("Supervisor settings changed before this wake could start.");
    error.name = "SessionCreateRefused";
    throw error;
  }
}

export const unconfirmedScheduledAdmission =
  "Prompt Studio could not confirm this wake's session. Check Sessions for the original task before scheduling it again.";

export async function beginScheduledAdmission(
  ctx: ExtensionContextBase,
  { record, run }: { record: StorageRecord; run: AgentRun },
) {
  if (run.submissionStarted) throw new Error(unconfirmedScheduledAdmission);
  // Submission keys are account-scoped. Once a request may have crossed the host boundary,
  // only an exact receipt can resolve it. A missing receipt cannot justify another submission.
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: record.recordId, expectedRevision: record.revision, set: { "/submissionStarted": true } }],
    }),
  );
  const current = await ctx.storage.records.read(record.recordId);
  return { record: current, run: runSchema.parse(current.value) };
}
