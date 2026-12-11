import { createHash } from "node:crypto";
import type { HarnessRestrictedTargetV1, RestrictedSessionInputV1, RestrictedSessionsApi } from "pstdio-api-contracts";
import { assertRestrictedHarnessTarget } from "pstdio-api-runtime-host";
import { z } from "zod";
import type { ExtensionsRouteDeps } from "../extensions/deps";

export const restrictedTargetSchema = z.strictObject({
  authorityRevision: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[\x21-\x7e]+$/),
  label: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine((text) => Array.from(text).every((char) => char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127)),
  model: z.string().trim().min(1).max(160),
  params: z
    .record(z.string().max(80), z.union([z.string().max(256), z.boolean()]))
    .refine((params) => Object.keys(params).length <= 32)
    .optional(),
});

export async function readQualifiedHarnessTarget(
  deps: Pick<ExtensionsRouteDeps, "harnessRegistry">,
  projectId: string,
  harnessId: string,
) {
  const harness = await deps.harnessRegistry.get(harnessId, { projectId });
  const required = !!harness?.getRestrictedTarget;
  if (!required || !(await harness!.capabilities({ projectId })).includes("PromptOnlySessions"))
    return { required, target: null };
  const value = await harness!.getRestrictedTarget!({ projectId });
  return { required, target: value === null ? null : restrictedTargetSchema.parse(value) };
}

export function qualifiedRestrictedTargetId(
  owner: { project_id: string; owner_id: string; extension_id: string; device_id: string },
  harnessId: string,
  target: HarnessRestrictedTargetV1,
) {
  const identity = [
    owner.project_id,
    owner.owner_id,
    owner.extension_id,
    owner.device_id,
    harnessId,
    target.authorityRevision,
    target.label,
    target.model,
    Object.entries(target.params ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  ];
  return `qualified-v1:${createHash("sha256").update(JSON.stringify(identity)).digest("hex")}`;
}

type TargetOwner = Parameters<typeof qualifiedRestrictedTargetId>[0];
export const createQualifiedTargetQuery =
  (
    deps: Pick<ExtensionsRouteDeps, "harnessRegistry">,
    projectId: string,
    identity: () => Promise<TargetOwner>,
  ): NonNullable<RestrictedSessionsApi["qualifiedTarget"]> =>
  async ({ harnessId }) => {
    const owner = await identity();
    const { target } = await readQualifiedHarnessTarget(deps, projectId, harnessId);
    return target
      ? {
          contractVersion: 1,
          id: qualifiedRestrictedTargetId(owner, harnessId, target),
          label: target.label,
          harness: { harnessId, model: target.model, ...(target.params ? { params: target.params } : {}) },
        }
      : null;
  };

export async function requireSelectedRestrictedTarget(
  deps: Pick<ExtensionsRouteDeps, "harnessRegistry">,
  projectId: string,
  owner: TargetOwner,
  input: Pick<RestrictedSessionInputV1, "harness" | "qualifiedTargetId">,
) {
  const { target, required } = await readQualifiedHarnessTarget(deps, projectId, input.harness.harnessId);
  if (required && !input.qualifiedTargetId) throw new Error("restricted_target_selection_required");
  if (!input.qualifiedTargetId) return null;
  if (!target || input.qualifiedTargetId !== qualifiedRestrictedTargetId(owner, input.harness.harnessId, target))
    throw new Error("restricted_target_changed");
  assertRestrictedHarnessTarget(target, target, input.harness);
  return target;
}
