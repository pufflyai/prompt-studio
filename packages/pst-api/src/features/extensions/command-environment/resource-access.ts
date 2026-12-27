import { createHash } from "node:crypto";
import type {
  InvocationAuthority,
  ResourceAccessDecision,
  ResourceAccessRequest,
  ResourceOperation,
  ResourceParticipant,
  ResourceRef,
} from "pst-api-contracts/extension-kernel";
import type { ExtensionsRouteDeps } from "../deps";
import { executeProjectExtensionCommand } from "../execute-project-extension-command";
import { canonicalResource } from "./resource-link-policy";
import { resolveResourceRecords } from "./resource-resolution";

export const participantIdentity = (
  personId: string,
  deviceId: string,
  actor: ResourceParticipant["actor"],
): ResourceParticipant => ({
  personId,
  deviceId,
  actor,
  displayName: `Member ${createHash("sha256").update(personId).digest("hex").slice(0, 8)}`,
});
const denied = (reason: string): ResourceAccessDecision => ({ allowed: false, reason });
const operations: ResourceOperation[] = ["view", "join-presence", "broadcast", "supply-agent-context", "approve"];
const actorOf = (authority: InvocationAuthority) => {
  const subject = authority.subject;
  if (!subject) return;
  if (subject.kind === "human") return { kind: "human" } as const;
  if (subject.deviceId !== authority.deviceId) return;
  if (subject.kind === "automation") return { kind: "automation", runId: subject.runId } as const;
  return { kind: "agent", requestId: subject.requestId } as const;
};

export const createAccessCheck = (
  deps: ExtensionsRouteDeps,
  input: { projectId: string; extensionId: string; signal?: AbortSignal; authority?: InvocationAuthority },
) => {
  const { projectId, signal } = input;
  const authority = input.authority;
  const actor = authority?.projectId === projectId ? actorOf(authority) : undefined;
  const deviceId = authority?.deviceId;
  const verify = actor && deps.accountService.projectParticipant(projectId);
  return async (resource: ResourceRef, operation: ResourceOperation): Promise<ResourceAccessDecision> => {
    if (!verify || !actor || !operations.includes(operation) || resource.device || !resource.id)
      return denied("Verified access required.");
    const member = await verify(signal);
    if (!member || member.deviceId !== deviceId) return denied("Current project access could not be verified.");
    const participant = participantIdentity(member.personId, deviceId, actor);
    const { type, id, extensionId } = await canonicalResource(deps, input, resource);
    const ref = { type, id, projectId, extensionId };
    const { runtime } = await deps.extensionRuntimeCatalog.get(projectId);
    const owner = runtime.resourceKinds.find((k) => k.extensionId === extensionId && k.localId === type)?.contribution
      .authorizeAccess;
    if (!owner || (owner.extensionId && owner.extensionId !== extensionId))
      return denied("Resource access is unavailable.");
    const { resolved } = await resolveResourceRecords(deps, { ...input, requireReadOnly: true, protectInputs: true }, [
      ref,
    ]);
    if (!resolved.length || resolved[0]?.resource.device) return denied("Resource unavailable.");
    const params = { resource: ref, participant, operation } satisfies ResourceAccessRequest;
    const { outcome } = await executeProjectExtensionCommand(deps, {
      projectId,
      commandId: `${extensionId}.command.${owner.id}`,
      expectedRuntime: runtime,
      protectInputs: true,
      signal,
      body: { params: structuredClone(params), resource: ref, source: "api", requireReadOnly: true },
    });
    if (
      !outcome.ok ||
      !outcome.value ||
      typeof outcome.value !== "object" ||
      !("allowed" in outcome.value) ||
      outcome.value.allowed !== true
    )
      return denied("Resource owner denied access.");
    // A slow owner check may span a project revocation or a provider replacement.
    if (!(await verify(signal)) || (await deps.extensionRuntimeCatalog.get(projectId)).runtime !== runtime)
      return denied("Project or resource access changed.");
    signal?.throwIfAborted();
    return { allowed: true, participant: structuredClone(participant) };
  };
};
