import { openPublishedCatalog } from "../publication/catalog";

/** Legacy catalog fixtures exercise raw legacy-record damage and merge scenarios. */
export const openLegacyPublicationCatalog = async (...args: Parameters<typeof openPublishedCatalog>) => {
  const catalog = await openPublishedCatalog(...args);
  if (catalog.storage !== "legacy") throw new Error("This fixture requires the legacy publication catalog");
  return catalog;
};
