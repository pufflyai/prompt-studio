import { mergeText } from "../core/text";
import type { NativeEvidenceScope } from "./binding";
import type { NativePublishIntent } from "./metadata-types";
import type { captureNativePublication } from "./publication-snapshot";
import type { NativeResources } from "./resources";

export const prepareNativeScopeWitness = async (
  captured: ReturnType<typeof captureNativePublication>,
  sourceId: string,
  scope: NativeEvidenceScope,
  resources: NativeResources,
) => {
  const record = captured.oldById.get(scope.field.itemId);
  const graph =
    record?.kind === scope.field.kind && !record.deleted
      ? (record.texts?.[scope.field.path] ?? mergeText([]).state)
      : mergeText([]).state;
  const oldAccepted = await resources.graph(graph);
  const current = captured.currentByScope.get(sourceId) ?? [];
  for (const item of current) {
    const body = await resources.body(item.entry.save);
    if (body.saveHash !== item.carrier.body.saveHash || body.file.sha256 !== item.carrier.body.file.sha256)
      throw new Error("Native transition backing differs from the original authoritative body");
    if (item.carrier.condition) resources.existingCondition(item.carrier.condition);
  }
  const conditions: NativePublishIntent["conditions"] = [];
  for (const item of current) if (item.condition) conditions.push(await resources.condition(item.condition));
  const affected = [
    ...new Set([scope.field.itemId, ...current.flatMap(({ entry }) => entry.save.changes.map((change) => change.id))]),
  ];
  const snapshot = await resources.snapshot(
    Buffer.from(
      JSON.stringify({
        format: 1,
        sourceId,
        binding: scope.field,
        localAuthorityId: scope.localAuthorityId,
        previous: captured.previous,
        target: captured.targetValue,
        oldRecords: affected.map((id) => [id, captured.oldById.get(id) ?? null]),
        targetRecords: affected.map((id) => [id, captured.targetById.get(id) ?? null]),
        pending: current.map(({ carrier, entry }) => ({
          id: carrier.id,
          bodyHash: carrier.body.saveHash,
          batch: entry.batch,
          seal: carrier.seal,
        })),
      }),
    ),
  );
  return { oldAccepted, conditions, snapshot, current };
};
