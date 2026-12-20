import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, JsonObject } from "@pstdio/sdk/extensions";
import type { StoredTicket } from "./types";

export const importedAddress = ({ records }: ExtensionStorageApi, id: string) =>
  projectCollectionItemId(records.projectId, "tickets", id);
export const seedImported = async (storage: ExtensionStorageApi, ticket: { id: string }, native = false) => {
  const { records } = storage;
  const value = JSON.parse(JSON.stringify(ticket)) as JsonObject;
  const edit = native
    ? { kind: "ticket", id: projectRecordId(records.projectId, `ticket:${ticket.id}`), replace: value }
    : { kind: "tickets", id: importedAddress(storage, ticket.id), replace: { value } };
  const result = await records.commit({ operationId: records.ids.create(), edits: [edit] });
  if (result.state === "refused") throw new Error("Cannot seed imported ticket");
};
export const readImported = async (storage: ExtensionStorageApi, id: string) =>
  (await storage.records.get(importedAddress(storage, id)))?.value.value as unknown as StoredTicket | undefined;

export const importedTickets = async ({ records }: ExtensionStorageApi) =>
  (await records.query({ kind: "tickets", limit: 100 })).rows.map((row) => row.value.value as unknown as StoredTicket);
