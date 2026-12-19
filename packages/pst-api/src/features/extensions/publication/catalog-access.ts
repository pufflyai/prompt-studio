import type { StorageRecord, TeamExtensionPolicy } from "pstdio-sync-contracts";
import type { createCorePublishedExtensions } from "../../../services/core-records/published-extension";
import type { PublishedExtensionChoice } from "../../../services/core-records/published-extension-types";
import type { createPublicationCatalog } from "./catalog-store";
import { publicationRemoved } from "./team-policy";
import { packageMetadataSchema, publicationSchema, selectionSchema } from "./types";

type LegacyCatalog = ReturnType<typeof createPublicationCatalog>;
export type PublishedCatalog =
  | (LegacyCatalog & { storage: "legacy" })
  | (ReturnType<typeof createCorePublishedExtensions> & { storage: "records" });
type LegacyChoice = Awaited<ReturnType<LegacyCatalog["read"]>>;

const legacyChoice = (
  record: LegacyChoice,
  raw?: Pick<StorageRecord, "value" | "deleted">,
): PublishedExtensionChoice => {
  const value = raw?.value ?? record.value;
  const object = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const selector = selectionSchema.safeParse({
    revision: object.revision,
    enabled: object.enabled,
    teamPolicyRevision: object.teamPolicyRevision,
  });
  const publication = publicationSchema.safeParse(record.value);
  return {
    extensionId: record.recordId,
    revision: record.revision,
    ...(typeof object.teamPolicyRevision === "string" && { teamPolicyRevision: object.teamPolicyRevision }),
    selector: selector.success ? selector.data : null,
    publication: publication.success ? publication.data : null,
    asset: record.asset,
    exists: record.exists,
    removed: publicationRemoved(raw ?? record),
    damaged: record.damaged,
  };
};
export const readPublishedChoice = async (catalog: PublishedCatalog, id: string) => {
  if (catalog.storage === "records") return catalog.read(id);
  const record = await catalog.read(id);
  return legacyChoice(record, await catalog.records.read(id));
};
/** A removed selector is still an explicit choice and must suppress default installation. */
export const hasPublishedChoice = async (catalog: PublishedCatalog, id: string) => {
  if (catalog.storage === "legacy") {
    const row = await catalog.records.read(id);
    return row.exists || row.deleted;
  }
  const choice = await catalog.read(id);
  return choice.exists || choice.removed;
};

/** Activation needs the selected set; only the records provider's indexed selector windows are traversed. */
export const listPublishedChoices = async (catalog: PublishedCatalog, policy?: TeamExtensionPolicy[]) => {
  if (catalog.storage === "legacy") return (await catalog.list(policy)).map((row) => legacyChoice(row));
  const rows: PublishedExtensionChoice[] = [];
  let after: string | undefined;
  do {
    const page = await catalog.list({ limit: 200, after });
    rows.push(...page.rows);
    if (page.next && page.next === after) throw new Error("Published-extension page did not advance");
    after = page.next ?? undefined;
  } while (after);
  return rows;
};
export const readPublishedPackage = async (catalog: PublishedCatalog, revision: string) => {
  if (catalog.storage === "records") return catalog.package(revision);
  const record = await catalog.records.read(`package:${revision}`);
  const metadata = packageMetadataSchema.safeParse(record.value);
  if (record.deleted || !metadata.success || !record.asset || record.asset.sha256 !== revision) return undefined;
  return { metadata: metadata.data, asset: record.asset };
};
