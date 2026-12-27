import type {
  InvocationAuthority,
  ResourceAccessDecision,
  ResourceAccessRequest,
  ResourceOperation,
  ResourceRef,
} from "pst-api-contracts/extension-kernel";
import { participantIdentity } from "../../../services/account/participant-identity";
import type { ExtensionsRouteDeps } from "../deps";
import { executeProjectExtensionCommand } from "../execute-project-extension-command";
import { canonicalResource } from "./resource-link-policy";
import { resolveResourceRecords } from "./resource-resolution";

const denied = (reason: string): ResourceAccessDecision => ({ allowed: false, reason });
const commandForOwner = (extensionId: string, owner?: { id: string; extensionId?: string }) => {
  if (!owner || (owner.extensionId && owner.extensionId !== extensionId)) return;
  return `${extensionId}.command.${owner.id}`;
};
const permits = (value: unknown) => value && typeof value === "object" && "allowed" in value && value.allowed === true;
const operations: ResourceOperation[] = ["view", "join-presence", "broadcast", "supply-agent-context", "approve"];
const validRequest = (checks: ResourceOperation[], resource: ResourceRef) =>
  checks.every((op) => operations.includes(op)) && !resource.device && !!resource.id;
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
  input: {
    projectId: string;
    extensionId: string;
    signal?: AbortSignal;
    authority?: InvocationAuthority;
    additional?: ResourceOperation[];
  },
) => {
  const { projectId, signal, additional = [] } = input;
  const authority = input.authority;
  const actor = authority?.projectId === projectId ? actorOf(authority) : undefined;
  const deviceId = authority?.deviceId;
  const verify = actor && deps.accountService.projectParticipant(projectId);
  return async (resource: ResourceRef, requested: ResourceOperation): Promise<ResourceAccessDecision> => {
    const checks = [requested, ...additional];
    if (!verify || !actor || !validRequest(checks, resource)) return denied("Verified access required.");
    const member = await verify(signal);
    if (!member || member.deviceId !== deviceId) return denied("Current project access could not be verified.");
    const participant = participantIdentity(member.personId, deviceId, actor);
    const { type, id, extensionId } = await canonicalResource(deps, input, resource);
    const ref = { type, id, projectId, extensionId };
    const { runtime } = await deps.extensionRuntimeCatalog.get(projectId);
    const owner = runtime.resourceKinds.find((k) => k.extensionId === extensionId && k.localId === type)?.contribution
      .authorizeAccess;
    const commandId = commandForOwner(extensionId, owner);
    if (!commandId) return denied("Resource access is unavailable.");
    const { resolved } = await resolveResourceRecords(deps, { ...input, requireReadOnly: true, protectInputs: true }, [
      ref,
    ]);
    if (!resolved.length || resolved[0]?.resource.device) return denied("Resource unavailable.");
    for (const operation of checks) {
      const params = { resource: ref, participant, operation } satisfies ResourceAccessRequest;
      const { outcome } = await executeProjectExtensionCommand(deps, {
        projectId,
        commandId,
        expectedRuntime: runtime,
        protectInputs: true,
        signal,
        body: { params: structuredClone(params), resource: ref, source: "api", requireReadOnly: true },
      });
      if (!outcome.ok || !permits(outcome.value)) return denied("Resource owner denied access.");
    }
    // A slow owner check may span a project revocation or a provider replacement.
    if (!(await verify(signal)) || deps.extensionRuntimeCatalog.readPublishedSnapshot(projectId)?.runtime !== runtime)
      return denied("Project or resource access changed.");
    signal?.throwIfAborted();
    return { allowed: true, participant: structuredClone(participant) };
  };
};
