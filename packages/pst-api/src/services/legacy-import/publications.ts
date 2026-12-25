import { assetReferenceSchema } from "pst-api-contracts";
import type { Cursor, JsonObject, Store } from "pstdio-records";
import {
  packageMetadataSchema,
  publicationRemovalSchema,
  selectionSchema,
} from "../../features/extensions/publication/types";
import {
  publishedExtensionId,
  publishedPackageId,
  publishedSelectionId,
} from "../core-records/published-extension-read";
import { recordId } from "../records/identity";

const kind = "core/published-extension";
const publicationValue = (sourceId: string, raw: JsonObject, deleted: boolean): JsonObject => {
  if (sourceId.startsWith("package:")) {
    const { $asset, ...fields } = raw;
    const metadata = packageMetadataSchema.parse(fields);
    const asset = assetReferenceSchema.parse($asset);
    if (deleted || sourceId !== `package:${asset.sha256}`) throw new Error("Invalid legacy package identity");
    return {
      type: "package",
      extensionId: publishedExtensionId(metadata.extensionId),
      version: metadata.version,
      asset: { $asset: asset },
    };
  }
  const extensionId = publishedExtensionId(sourceId);
  if (deleted) return { type: "selection", extensionId, removed: true };
  if (raw.removed === true) return { type: "selection", extensionId, ...publicationRemovalSchema.parse(raw) };
  return { type: "selection", extensionId, removed: false, ...selectionSchema.parse(raw) };
};

export const publicationMapping = (sourceId: string) => {
  const packageRow = sourceId.startsWith("package:");
  const id = recordId(
    "core",
    packageRow ? publishedPackageId(sourceId.slice("package:".length)) : publishedSelectionId(sourceId),
  );
  return {
    id,
    kind,
    immutable: packageRow,
    value: (raw: JsonObject, deleted: boolean) => publicationValue(sourceId, raw, deleted),
  };
};

export const verifyPublications = (store: Store) => {
  let after: Cursor | undefined;
  do {
    const page = store.query({ kind, limit: 200, after });
    for (const { val } of page.rows) {
      if (val.type !== "selection" || val.removed === true) continue;
      const pkg = store.get(recordId("core", publishedPackageId(String(val.revision))));
      if (
        !pkg ||
        pkg.vdeleted ||
        pkg.kind !== kind ||
        pkg.val.type !== "package" ||
        pkg.val.extensionId !== val.extensionId
      )
        throw new Error("Unresolved legacy package selection");
    }
    after = page.next ?? undefined;
  } while (after);
};
