import type { RecordsService } from "../../records/types";
import { createNumberAllocator, type NumberAllocatorInput } from "./allocate";
import { numberId } from "./model";
import { createNumberReader, type NumberResource } from "./reader";

/** Host-only core operations; extension callers receive the owner-bound resources API. */
export const createCoreResourceNumbers = (input: NumberAllocatorInput & { records: RecordsService }) => ({
  ...createNumberAllocator(input),
  ...createNumberReader(input.open),
  async removed(resource: NumberResource) {
    const records = input.records.forOwner({ projectId: resource.projectId, ownerId: "core", signal: resource.signal });
    const id = numberId(resource.extensionId, resource.kind, resource.id);
    if (!(await records.get(id))) return;
    await records.commit({
      operationId: `resource-number-removed:${id}`,
      edits: [{ id, kind: "resource-number", set: { "/removed": true } }],
    });
  },
});
