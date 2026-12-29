import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Article = { id: string; title: string; url: string; read: boolean };

export const articlesChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.reading-list", id: "changed" });

export async function readArticles(storage: ExtensionStorageApi) {
  const records = await storage.records.list();
  return records.map((record) => record.value as Article);
}
