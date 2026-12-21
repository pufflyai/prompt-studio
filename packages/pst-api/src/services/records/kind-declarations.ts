import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import type { Schema } from "pstdio-records";
import { readRecordField } from "../records-native/source";
import { artifactDocumentKind, artifactRecordKind } from "../shared-files/artifact-storage";
import { kindName, requestHash } from "./identity";
import { kindRegistry } from "./project-observers";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

export const runtimeRecordKinds = (kinds: RecordKindDeclarations, mounted: boolean) => {
  if (Object.hasOwn(kinds, artifactRecordKind) || Object.hasOwn(kinds, artifactDocumentKind))
    throw new Error("This record kind is reserved for artifact files");
  return mounted ? { ...kinds, [artifactRecordKind]: {}, [artifactDocumentKind]: { text: ["/text"] } } : kinds;
};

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
  peek(owner: RecordsOwner): SpaceHandle | undefined;
  assertOwner(owner: RecordsOwner): void;
}) => ({
  async nativeField(owner: RecordsOwner, id: string, path: string) {
    const handle = await input.open(owner);
    await handle.store.durable();
    input.assertOwner(owner);
    if (input.peek(owner) !== handle) throw new Error("Native Records space changed");
    return readRecordField(handle, owner, id, path);
  },
  kindSignature(owner: RecordsOwner, expected?: RecordKindDeclarations) {
    input.assertOwner(owner);
    const handle = input.peek(owner);
    if (!handle) return undefined;
    const actual = Object.fromEntries(
      Object.entries(handle.store.schema).filter(([kind]) => kind.startsWith(`${owner.ownerId}/`)),
    );
    if (
      expected &&
      Object.entries(recordKindDeclarations(owner.ownerId, expected)).some(
        ([kind, definition]) => requestHash(actual[kind] ?? null) !== requestHash(definition),
      )
    )
      return undefined;
    return requestHash(actual);
  },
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
  async ensureDocumentKind(owner: RecordsOwner) {
    const space = await input.open(owner);
    const declared = space.store.schema[kindName(owner.ownerId, "document")];
    if (declared) {
      if (!declared.text?.includes("/text")) throw new Error("The document kind requires collaborative text at /text");
      return;
    }
    space.store.registerKinds(recordKindDeclarations(owner.ownerId, { document: { text: ["/text"] } }));
    await space.store.durable();
  },
  async registerKinds(owner: RecordsOwner & { kinds: RecordKindDeclarations }) {
    const space = await input.open(owner);
    space.store.registerKinds(recordKindDeclarations(owner.ownerId, owner.kinds));
    await space.store.durable();
  },
});
