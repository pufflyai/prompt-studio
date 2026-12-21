import { expect } from "bun:test";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { EndpointApp } from "../../test-utils/test-with-app";

export const saveOfflineNote = async (host: EndpointApp, id: string, extensionId: string, title: string) => {
  const { recordsService: service, extensionStorageService: legacy } = host.deps;
  if (service) {
    const owner = { projectId: id, ownerId: extensionId };
    const kinds = { note: { refs: "links" } };
    await service.registerKinds({ ...owner, kinds });
    const records = service.forOwner(owner);
    const unopened = service.forOwner({ ...owner, ownerId: "example.not-yet-open" });
    await records.commit({ operationId: "local-save", edits: [{ id: "note", kind: "note", replace: { title } }] });
    return {
      check: async () => expect((await records.get("note"))?.value).toEqual({ title }),
      checkFrozen: async () => {
        await expectRejection(
          records.commit({
            operationId: "late-edit",
            edits: [{ id: "late", kind: "note", replace: { title: "late" } }],
          }),
        ).toThrow("This device is removing");
        await expectRejection(unopened.get("note")).toThrow("This device is removing");
        await expectRejection(unopened.outcome("late-edit")).toThrow("This device is removing");
        await expectRejection(service.registerKinds({ ...owner, kinds })).toThrow("This device is removing");
        await expectRejection(records.query({ kind: "note", limit: 10 })).toThrow("This device is removing");
        await expectRejection(records.count({ kind: "note" })).toThrow("This device is removing");
      },
    };
  }
  if (!legacy) throw new Error("Missing project storage");
  const owner = { workbenchId: id, extensionId };
  const data = await legacy.open({ owner });
  const unopened = await legacy.open({ owner: { ...owner, extensionId: "example.not-yet-open" } });
  await data.records.commit({
    operationId: "local-save",
    edits: [{ recordId: "note", expectedRevision: (await data.records.read("note")).revision, replace: title }],
  });
  await data.records.defineIndexes([{ name: "notes", fields: { title: { path: ["title"], type: "string" } } }]);
  return {
    check: async () => expect(await data.records.read("note")).toMatchObject({ exists: true, value: title }),
    checkFrozen: async () => {
      await expectRejection(
        data.records.commit({ operationId: "late-edit", edits: [{ recordId: "late", replace: "late" }] }),
      ).toThrow("This device is removing");
      await expectRejection(unopened.records.read("note")).toThrow("This device is removing");
      await expectRejection(unopened.records.outcome("late-edit")).toThrow("This device is removing");
      await expectRejection(data.records.defineIndexes([])).toThrow("This device is removing");
      await expectRejection(data.records.query({ index: "notes" })).toThrow("This device is removing");
      await expectRejection(data.records.aggregate({ index: "notes" })).toThrow("This device is removing");
    },
  };
};
