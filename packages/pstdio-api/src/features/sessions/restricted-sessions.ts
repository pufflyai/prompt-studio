import { createHash } from "node:crypto";
import type { RestrictedSessionInputV1, RestrictedSessionsApi } from "pstdio-api-contracts/extension-kernel";
import { z } from "zod";
import { createSessionAccess, type SessionApiScope } from "../extensions/command-environment/session-access";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { boundedRequestText } from "./restricted-session-messages";
import {
  admissionRecordKey,
  collectRestrictionMetadata,
  policyRecordKey,
  requireRestrictionSave,
  reservedRestrictedSession,
  restrictedAdmissionSchema,
  restrictedNativeKey,
  restrictedScopeKey,
  restrictionRecords,
  restrictionRetentionDate,
} from "./restricted-session-policy";
import { createQualifiedTargetQueries, requireSelectedRestrictedTarget } from "./restricted-targets";
import {
  canonicalSubmission,
  createSessionSubmissionsApi,
  resolveSubmissionIdentity,
  withAdmissionLock,
} from "./session-submissions";
import { submittedRequestId } from "./submitted-message-identity";

const inputSchema = z.strictObject({
  contractVersion: z.literal(1),
  key: z.string().min(1).max(160),
  title: z.string().min(1).max(1024),
  workspaceId: z.string().min(1),
  prompt: z
    .string()
    .min(1)
    .refine((text) => Buffer.byteLength(text) <= 144 * 1024),
  harness: z.strictObject({
    harnessId: z.string().min(1),
    model: z.string().optional(),
    params: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
  }),
  precondition: z.strictObject({ recordId: z.string().min(1), revision: z.string().min(1) }).optional(),
  qualifiedTargetId: z.string().min(1).max(160).optional(),
  anchors: z.array(z.object({ type: z.string(), id: z.string() }).passthrough()).optional(),
  limits: z.strictObject({
    timeoutMs: z.number().int().min(1).max(600000),
    maxOutputBytes: z
      .number()
      .int()
      .min(1)
      .max(16 * 1024),
  }),
});
const internalKey = restrictedNativeKey;
const keySchema = z.string().min(1).max(160);

export const createRestrictedSessionsApi = (
  deps: ExtensionsRouteDeps,
  scope: SessionApiScope,
): RestrictedSessionsApi => {
  const g1 = createSessionSubmissionsApi(deps, scope);
  const access = createSessionAccess(deps, scope);
  const readAdmission = async (key: string) => {
    keySchema.parse(key);
    const owner = await resolveSubmissionIdentity(deps, scope, key);
    const records = await restrictionRecords(deps, scope.projectId);
    const row = await records.read(records.id(admissionRecordKey(restrictedScopeKey(owner))));
    const value = row.exists && !row.deleted ? restrictedAdmissionSchema.parse(row.value) : null;
    if (value && value.deviceId !== owner.device_id) throw new Error("restricted_session_device_mismatch");
    return { owner, records, row, value };
  };
  const capability = async ({ harnessId }: { harnessId: string }) => {
    const harness = await deps.harnessRegistry.get(harnessId, { projectId: scope.projectId });
    const supported =
      !!harness && (await harness.capabilities({ projectId: scope.projectId })).includes("PromptOnlySessions");
    return {
      contractVersion: 1 as const,
      supported,
      ...(!supported ? { reason: "restricted_execution_unavailable" } : {}),
    };
  };
  const get = async ({ key }: { key: string }) => {
    const saved = await readAdmission(key);
    if (!saved.value?.sessionId) return null;
    const receipt = await g1.get({ key: internalKey(key) });
    if (!receipt) return null;
    if (receipt.sessionId !== saved.value.sessionId || receipt.deviceId !== saved.value.deviceId)
      throw new Error("restricted_receipt_mismatch");
    return { ...receipt, key };
  };
  return {
    capability,
    ...createQualifiedTargetQueries(deps, scope.projectId, () =>
      resolveSubmissionIdentity(deps, scope, "qualified-target"),
    ),
    get,
    submit: async (raw: RestrictedSessionInputV1) => {
      const { precondition, ...input } = inputSchema.parse(raw) as RestrictedSessionInputV1;
      const expected = createHash("sha256")
        .update(JSON.stringify(canonicalSubmission(input)))
        .digest("hex");
      const api = createSessionSubmissionsApi(deps, scope, {
        prepare: async () => {
          // Serialize retention with admission/cancellation so a reserved policy
          // cannot expire between recovery and durable session creation.
          await collectRestrictionMetadata(deps, scope.projectId);
          const saved = await readAdmission(input.key);
          const reserved = reservedRestrictedSession(saved.value);
          if (saved.value?.cancelledAt) throw new Error("restricted_session_cancelled");
          if (saved.value?.fingerprint && saved.value.fingerprint !== expected) throw new Error("idempotency_conflict");
          if (reserved && (await get({ key: input.key }))) return reserved;
          if (!(await capability(input.harness)).supported) throw new Error("restricted_execution_unavailable");
          const qualifiedTarget = await requireSelectedRestrictedTarget(deps, scope.projectId, saved.owner, input);
          // A failed G1 guard may leave only a reservation. Fresh target consent
          // is still required before that reservation can become an admission.
          if (reserved) return reserved;
          const value = {
            projectId: scope.projectId,
            ownerId: saved.owner.owner_id,
            deviceId: saved.owner.device_id,
            extensionId: scope.extensionId!,
            key: input.key,
            createdAt: new Date().toISOString(),
            gcAfter: restrictionRetentionDate(),
            sessionId: crypto.randomUUID(),
            fingerprint: expected,
            harnessId: input.harness.harnessId,
            restriction: {
              kind: "prompt-only-v1" as const,
              deadline: new Date(Date.now() + input.limits.timeoutMs).toISOString(),
              maxOutputBytes: input.limits.maxOutputBytes,
              ...(qualifiedTarget ? { qualifiedTarget } : {}),
            },
          };
          await access.requireProjectWorkspace(input.workspaceId);
          const policyId = saved.records.id(policyRecordKey(value.sessionId));
          requireRestrictionSave(
            await saved.records.commit({
              operationId: crypto.randomUUID(),
              edits: [
                { recordId: saved.row.recordId, expectedRevision: saved.row.revision, replace: value },
                { recordId: policyId, replace: value },
              ],
            }),
          );
          return { sessionId: value.sessionId, restriction: value.restriction };
        },
      });
      const receipt = await api.submit({
        key: internalKey(input.key),
        precondition,
        target: {
          kind: "new",
          title: input.title,
          workspaceId: input.workspaceId,
          harness: input.harness,
          anchors: input.anchors,
        },
        prompt: input.prompt,
      });
      return { ...receipt, key: input.key };
    },
    cancel: async ({ key }) => {
      let sessionId: string | undefined;
      await withAdmissionLock(async () => {
        const saved = await readAdmission(key);
        const value = saved.value ?? {
          projectId: scope.projectId,
          ownerId: saved.owner.owner_id,
          deviceId: saved.owner.device_id,
          extensionId: scope.extensionId!,
          key,
          createdAt: new Date().toISOString(),
          gcAfter: restrictionRetentionDate(),
        };
        const cancelled = { ...value, cancelledAt: value.cancelledAt ?? new Date().toISOString() };
        const edits = [{ recordId: saved.row.recordId, expectedRevision: saved.row.revision, replace: cancelled }];
        sessionId = value.sessionId;
        if (sessionId) {
          const policy = await saved.records.read(saved.records.id(policyRecordKey(sessionId)));
          const policyValue = policy.exists && !policy.deleted ? restrictedAdmissionSchema.parse(policy.value) : value;
          edits.push({
            recordId: policy.recordId,
            expectedRevision: policy.revision,
            replace: { ...policyValue, cancelledAt: cancelled.cancelledAt },
          });
        }
        // One durable boundary: dispatch must never recover an unfenced policy
        // after the caller's admission cancellation has already committed.
        const change = { operationId: crypto.randomUUID(), edits };
        requireRestrictionSave(
          await (saved.row.exists ? saved.records.commitIfCurrent(change) : saved.records.commit(change)),
        );
      });
      if (sessionId) {
        await access.requireProjectSession(sessionId);
        await deps.sessionService.cancel(sessionId);
      }
    },
    source: async (input) => {
      const maxBytes = z
        .number()
        .int()
        .min(1)
        .max(128 * 1024)
        .parse(input.maxBytes);
      const owner = await resolveSubmissionIdentity(deps, scope, "source");
      await access.requireProjectSession(input.sessionId);
      const prefix = `${input.sessionId}:`;
      if (!input.requestId.startsWith(prefix) || !/^\d+$/.test(input.requestId.slice(prefix.length)))
        throw new Error("restricted_source_request_mismatch");
      const position = Number(input.requestId.slice(prefix.length));
      if (!Number.isSafeInteger(position) || submittedRequestId(input.sessionId, position) !== input.requestId)
        throw new Error("restricted_source_request_mismatch");
      const row = await deps.sessionQueueEntriesService.getSubmissionByRequest(owner, input.sessionId, position);
      if (
        !row ||
        row.device_id !== owner.device_id ||
        row.status !== "completed" ||
        row.exit_cause !== "completed" ||
        row.deleted_at
      )
        throw new Error("restricted_source_unavailable");
      const messages = await boundedRequestText(deps, {
        ...input,
        assistantMessageIds: row.assistant_message_ids,
        maxBytes,
        includeUser: true,
      });
      const currentOwner = await resolveSubmissionIdentity(deps, scope, "source");
      if (currentOwner.owner_id !== owner.owner_id || currentOwner.device_id !== owner.device_id)
        throw new Error("restricted_session_owner_changed");
      return {
        projectId: scope.projectId,
        deviceId: row.device_id,
        sessionId: input.sessionId,
        requestId: input.requestId,
        messages,
      };
    },
    output: async ({ key }) => {
      const saved = await readAdmission(key);
      if (!saved.value?.sessionId || saved.value.cancelledAt) return null;
      const receipt = await get({ key });
      if (!receipt || receipt.status !== "completed" || receipt.exitCause !== "completed") return null;
      const policy = await saved.records.read(saved.records.id(policyRecordKey(receipt.sessionId)));
      const metadata = restrictedAdmissionSchema.parse(policy.value);
      if (metadata.cancelledAt || !metadata.completedAt || !metadata.restriction) return null;
      const messages = await boundedRequestText(deps, {
        sessionId: receipt.sessionId,
        requestId: receipt.requestId,
        assistantMessageIds: receipt.assistantMessageIds,
        maxBytes: 128 * 1024,
        includeUser: false,
      });
      const text = messages.map((message) => message.text).join("\n");
      if (Buffer.byteLength(text) > metadata.restriction.maxOutputBytes) throw new Error("restricted_output_limit");
      const current = await readAdmission(key);
      if (
        !current.value ||
        current.value.cancelledAt ||
        current.owner.owner_id !== saved.owner.owner_id ||
        current.owner.device_id !== saved.owner.device_id
      )
        return null;
      return { receipt, text };
    },
  };
};
