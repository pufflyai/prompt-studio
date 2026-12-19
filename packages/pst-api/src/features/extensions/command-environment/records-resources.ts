import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { RecordsResourcesApi } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionsRouteDeps } from "../deps";
import { allocationPrefix, createResourceCommonApi, readOwnedKind } from "./resources";

export const createRecordsResourcesApi = (
  deps: ExtensionsRouteDeps,
  input: { projectId: string; extensionId: string; signal?: AbortSignal; resourceLinksReadOnly?: boolean },
  access: { write(): Promise<void> },
): RecordsResourcesApi => {
  const numbers = deps.resourceNumberRecords;
  if (!numbers) throw new Error("Records resource allocation is unavailable in this host");
  const owner = {
    projectId: input.projectId,
    extensionId: canonicalExtensionId(input.extensionId),
    signal: input.signal,
  };
  const common = createResourceCommonApi(deps, { ...owner, resourceLinksReadOnly: input.resourceLinksReadOnly });
  const allocate = async () => {
    if (input.resourceLinksReadOnly) throw new Error("Anchor validators cannot create resources.");
    await access.write();
  };
  return {
    ...common,
    removed: async (resource) => {
      await common.removed(resource);
      await numbers.removed({ ...owner, kind: resource.type, id: resource.id });
    },
    identity: ({ kind, id }) => readOwnedKind(deps, owner, kind, () => numbers.identity({ ...owner, kind, id })),
    identityMany: ({ kind, ids }) =>
      readOwnedKind(deps, owner, kind, () => numbers.identityMany({ ...owner, kind, ids })),
    findByShorthand: ({ kind, shorthand }) =>
      readOwnedKind(deps, owner, kind, () => numbers.findByShorthand({ ...owner, kind, shorthand })),
    allocate: async ({ kind, operationId, record, id, idPrefix }) => {
      const request = structuredClone({
        kind,
        operationId,
        record: { kind: record.kind, value: record.value },
        id,
        idPrefix,
      });
      await allocate();
      return numbers.allocate({ ...request, ...owner, prefix: await allocationPrefix(deps, owner, request.kind) });
    },
    allocateMany: async ({ kind, operationId, records }) => {
      const request = structuredClone({
        kind,
        operationId,
        records: records.map(({ record, id, idPrefix }) => ({
          record: { kind: record.kind, value: record.value },
          id,
          idPrefix,
        })),
      });
      await allocate();
      return numbers.allocateMany({ ...request, ...owner, prefix: await allocationPrefix(deps, owner, request.kind) });
    },
  };
};
