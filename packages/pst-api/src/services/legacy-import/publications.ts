import { isDeepStrictEqual } from "node:util";
import { assetReferenceSchema } from "pst-api-contracts";
import {
  applyVisible,
  type Cursor,
  emptyRecord,
  flatten,
  type JsonObject,
  type RecordState,
  type Save,
  type Store,
  visible,
} from "pstdio-records";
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

// The legacy projection has already been checked against the original edits.
// Translate each edit in place to keep its operation, conditions and group order.
export const publicationRecord = (
  sourceId: string,
  original: RecordState,
  base: RecordState | undefined,
  pending: Save[],
  stamp: (record: RecordState) => RecordState,
) => {
  const packageRow = sourceId.startsWith("package:");
  const id = recordId(
    "core",
    packageRow ? publishedPackageId(sourceId.slice("package:".length)) : publishedSelectionId(sourceId),
  );
  const canonical = base ? emptyRecord(id, kind) : undefined;
  let raw = base?.val ?? {};
  let previous: JsonObject = {};
  if (canonical && base) {
    previous = canonical.val = publicationValue(sourceId, raw, base.deleted);
    stamp(canonical);
  }
  for (const save of pending) {
    const changes = save.changes.filter((change) => change.id === original.id);
    if (changes.length !== 1) throw new Error("Invalid legacy publication group");
    const change = changes[0]!;
    if (change.text || (packageRow && Object.keys(previous).length)) throw new Error("Invalid legacy publication edit");
    raw = change.del ? {} : applyVisible(raw, change, {});
    const next = publicationValue(sourceId, raw, !!change.del);
    const set = flatten(next);
    const unset = Object.keys(flatten(previous)).filter((path) => !Object.hasOwn(set, path));
    save.changes[save.changes.indexOf(change)] = { id, kind, set, ...(unset.length ? { unset } : {}) };
    previous = next;
  }
  const record = visible(id, kind, canonical, pending);
  if (!record || !isDeepStrictEqual(record.val, publicationValue(sourceId, original.val, original.vdeleted)))
    throw new Error("Publication verification failed");
  return record;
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
