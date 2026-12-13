import type { RecordKindDeclarations } from "pstdio-api-contracts/extension-kernel";
import type { Schema } from "pstdio-records";
import { kindName } from "./identity";
import { kindRegistry } from "./project-observers";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

export const recordKindDeclarations = (owner: string, kinds: RecordKindDeclarations) => {
  const schema: Schema = {};
  for (const [kind, definition] of Object.entries(kinds))
    schema[kindName(owner, kind)] = {
      indexes: [
        ["id"],
        ...(definition.indexes ?? []).map((index) => [...(index.equality ?? []), ...(index.orderBy ?? [])]),
      ],
      ...(definition.text && { text: [...definition.text] }),
      ...(definition.refs && { refs: definition.refs }),
    };
  return schema;
};

export const createRecordKindService = (input: {
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  assertOwner(owner: RecordsOwner): void;
}) => ({
  async projectKinds(projectId: string) {
    const handle = await input.open({ projectId, ownerId: "core" });
    await handle.store.durable();
    input.assertOwner({ projectId, ownerId: "core" });
    return kindRegistry(handle.store.schema);
  },
  async registeredKinds(owner: RecordsOwner) {
    const handle = await input.open(owner);
    await handle.store.durable();
    input.assertOwner(owner);
    return kindRegistry(handle.store.schema)
      .filter((entry) => entry.ownerId === owner.ownerId)
      .map(({ kind, indexes }) => ({ kind, indexes }));
  },
  async registerKinds(owner: RecordsOwner & { kinds: RecordKindDeclarations }) {
    const space = await input.open(owner);
    space.store.registerKinds(recordKindDeclarations(owner.ownerId, owner.kinds));
    await space.store.durable();
  },
});
