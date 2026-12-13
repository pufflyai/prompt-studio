import type { HarnessParams, HarnessRestrictedTargetV1 } from "pstdio-api-contracts";

const paramsKey = (params?: HarnessParams) =>
  JSON.stringify(Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b)));

/** A provider identity alone is insufficient: compare the fresh destination policy,
 * exact model and every permitted setting. Never resolve ordinary project defaults. */
export function assertRestrictedHarnessTarget(
  actual: HarnessRestrictedTargetV1 | null,
  expected: HarnessRestrictedTargetV1 | undefined,
  input: { model?: string | null; params?: HarnessParams },
) {
  if (
    !actual ||
    !expected ||
    actual.authorityRevision !== expected.authorityRevision ||
    actual.label !== expected.label ||
    actual.model !== expected.model ||
    paramsKey(actual.params) !== paramsKey(expected.params) ||
    input.model !== expected.model ||
    paramsKey(input.params) !== paramsKey(expected.params)
  )
    throw new Error("restricted_target_changed");
}
