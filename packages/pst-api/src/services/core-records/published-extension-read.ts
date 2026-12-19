import { assetReferenceSchema } from "pstdio-api-contracts";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { JsonObject, Records, RecordView } from "pstdio-api-contracts/extension-kernel";
import { packageMetadataSchema, selectionSchema } from "../../features/extensions/publication/types";
import { requestHash } from "../records/identity";
import type { PublishedExtensionChoice } from "./published-extension-types";

export const publishedSelectionId = (id: string) => `published:selection:${canonicalExtensionId(id)}`;
export const publishedPackageId = (revision: string) => `published:package:${revision}`;
export const publishedExtensionId = (id: string) =>
  packageMetadataSchema.shape.extensionId.parse(canonicalExtensionId(id));
export const publishedJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as JsonObject;
const selectorValue = (value?: JsonObject) =>
  selectionSchema.safeParse({
    revision: value?.revision,
    enabled: value?.enabled,
    teamPolicyRevision: value?.teamPolicyRevision,
  });

export const createPublishedExtensionReader = (records: Records, projectId: string) => {
  const packageFor = async (revision: string) => {
    if (!/^[a-f0-9]{64}$/.test(revision)) return undefined;
    const row = await records.get(publishedPackageId(revision));
    if (row?.kind !== "published-extension" || row.value.type !== "package") return undefined;
    const metadata = packageMetadataSchema.safeParse({
      extensionId: row.value.extensionId,
      version: row.value.version,
    });
    const value = row.value.asset;
    const asset = assetReferenceSchema.safeParse(
      value && typeof value === "object" && !Array.isArray(value) ? value.$asset : undefined,
    );
    if (!metadata.success || !asset.success || asset.data.sha256 !== revision) return undefined;
    return { metadata: metadata.data, asset: asset.data };
  };
  const view = async (extensionId: string, row?: RecordView): Promise<PublishedExtensionChoice> => {
    const value = row?.value;
    const removed = value?.removed === true;
    const selector = selectorValue(value);
    const valid = value?.type === "selection" && value.extensionId === extensionId && selector.success;
    const pkg = valid && !removed ? await packageFor(selector.data.revision) : undefined;
    const matches = pkg?.metadata.extensionId === extensionId;
    return {
      extensionId,
      revision: requestHash([projectId, extensionId, row?.rev ?? 0, value ?? null]),
      ...(typeof value?.teamPolicyRevision === "string" && { teamPolicyRevision: value.teamPolicyRevision }),
      selector: valid ? selector.data : null,
      publication: matches && valid ? { ...pkg.metadata, ...selector.data } : null,
      asset: matches ? pkg.asset : null,
      exists: !!row,
      removed,
      damaged: !!row && !removed && (!valid || !matches),
    };
  };
  const read = async (rawId: string) => {
    const id = publishedExtensionId(rawId);
    const page = await records.query({
      kind: "published-extension",
      where: { id: publishedSelectionId(id) },
      limit: 1,
    });
    const row = page.rows[0];
    return { row, at: page.at, choice: await view(id, row) };
  };
  return { read, view, packageFor };
};
