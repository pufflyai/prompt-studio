import type { ExtensionContextBase, RestrictedSessionQualifiedTargetV1 } from "@pstdio/sdk/extensions";
import { z } from "zod";

export const reviewHarnessSchema = z.strictObject({
  contractVersion: z.literal(1),
  id: z.string().min(1).max(160),
  label: z.string().min(1).max(240),
  harness: z.strictObject({
    harnessId: z.string().min(1).max(160),
    model: z.string().min(1).max(160),
    params: z
      .record(z.string().max(80), z.union([z.string().max(256), z.boolean()]))
      .refine((value) => Object.keys(value).length <= 32)
      .optional(),
  }),
});

const targetKey = (target: RestrictedSessionQualifiedTargetV1 | undefined) =>
  target
    ? JSON.stringify([
        target.id,
        target.label,
        target.harness.harnessId,
        target.harness.model,
        Object.entries(target.harness.params ?? {}).sort(([a], [b]) => a.localeCompare(b)),
      ])
    : "unset";
export const sameReviewHarness = (
  a: RestrictedSessionQualifiedTargetV1 | undefined,
  b: RestrictedSessionQualifiedTargetV1 | undefined,
) => targetKey(a) === targetKey(b);

export async function qualifiedReviewApi(ctx: ExtensionContextBase, selected?: RestrictedSessionQualifiedTargetV1) {
  const api = ctx.sessions.restricted;
  if (!api?.qualifiedTarget || !selected) return null;
  const capability = await api.capability({ harnessId: selected.harness.harnessId });
  if (capability.contractVersion !== 1 || !capability.supported) return null;
  const current = await api.qualifiedTarget({ harnessId: selected.harness.harnessId });
  return current && sameReviewHarness(current, selected) ? api : null;
}

export async function chooseReviewHarness(
  ctx: ExtensionContextBase,
  previous: RestrictedSessionQualifiedTargetV1 | undefined,
  input: { enabled: boolean; reviewHarnessId?: string; reviewTargetId?: string },
) {
  const changing = input.reviewHarnessId !== undefined || input.reviewTargetId !== undefined;
  if (
    !input.enabled &&
    previous &&
    input.reviewTargetId === previous.id &&
    input.reviewHarnessId === previous.harness.harnessId
  )
    return previous;
  let selected = previous;
  if (changing) {
    if (!input.reviewHarnessId || !input.reviewTargetId) selected = undefined;
    else {
      const current = await ctx.sessions.restricted?.qualifiedTarget?.({ harnessId: input.reviewHarnessId });
      if (!current || current.id !== input.reviewTargetId)
        throw new Error("The review executor changed or is unavailable. Select its current destination and model.");
      selected = reviewHarnessSchema.parse(current);
    }
  }
  if (input.enabled && !selected) throw new Error("Choose a qualified review executor before enabling learning.");
  if (input.enabled && !(await qualifiedReviewApi(ctx, selected)))
    throw new Error("The review executor changed or is unavailable. Select its current destination and model.");
  return selected;
}
