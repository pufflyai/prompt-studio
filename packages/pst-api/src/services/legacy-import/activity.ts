import { isDeepStrictEqual } from "node:util";
import { activityAttachmentSchema, assetReferenceSchema, resourceActivityEntrySchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { Cursor, JsonObject, Store } from "pstdio-records";
import { activityAttachmentId, activityEntry, activityEntryId, activityScope } from "../core-records/activity-values";
import { numberId, numberRecordId, parseNumber } from "../core-records/resource-numbers/model";
import { recordId } from "../records/identity";
import { coreItemReference } from "../records/references";
import type { CoreMapping } from "./core-owner";

const kind = "core/activity";
const key = (id: string) => recordId("core", id);
const digest = /^[a-f0-9]{64}$/;
export const activityAddress = (source: string) => {
  const [type, id, ...extra] = source.split("/");
  if (!id || !digest.test(id) || extra.length || !["attachment-key", "attachment", "entry"].includes(type!))
    throw new Error("Unresolved legacy Activity address");
  return { id: key(`activity:${type}:${id}`), kind };
};

const entryValue = (store: Store, projectId: string, id: string, value: JsonObject) => {
  const { $asset, ...raw } = value;
  const entry = resourceActivityEntrySchema.parse(raw);
  const scope = activityScope(projectId, entry.resource);
  if (
    entry.id !== id ||
    raw.scope !== scope ||
    raw.root !== !entry.replyToId ||
    typeof raw.retryKey !== "string" ||
    !digest.test(raw.retryKey) ||
    raw.type !== undefined ||
    raw.bodyAsset !== undefined ||
    raw.links !== undefined ||
    (entry.origin && entry.origin.resource.projectId !== projectId) ||
    ($asset !== undefined && entry.body !== "")
  )
    throw new Error("Invalid legacy Activity entry");
  const links: JsonObject = {};
  const subject = entry.resource;
  const owner = canonicalExtensionId(subject.extensionId);
  const number = store.get(key(numberId(owner, subject.type, subject.id)));
  if (number && !number.vdeleted) {
    const ref = parseNumber(number.val);
    if (ref.legacyRecordId !== null && !ref.removed) {
      const target = coreItemReference(owner, ref.recordKind, numberRecordId(ref));
      links[`subject:${target.target}`] = target.details;
    }
  }
  if (entry.replyToId) links[`reply:${key(activityEntryId(entry.replyToId))}`] = true;
  if (entry.reviewFinding) links[`finding:${key(activityEntryId(entry.reviewFinding.reviewId))}`] = true;
  if (entry.kind === "review" && entry.implementationId)
    links[`implementation:${key(activityEntryId(entry.implementationId))}`] = true;
  for (const file of entry.attachments) links[`attachment:${key(activityAttachmentId(file.id))}`] = true;
  return {
    ...raw,
    type: "entry",
    links,
    ...($asset !== undefined ? { bodyAsset: { $asset: assetReferenceSchema.parse($asset) } } : {}),
  };
};

const attachmentValue = (projectId: string, id: string, value: JsonObject) => {
  const { scope, attachment, $asset, ...extra } = value;
  const file = activityAttachmentSchema.parse(attachment);
  const asset = assetReferenceSchema.parse($asset);
  if (
    Object.keys(extra).length ||
    typeof scope !== "string" ||
    JSON.parse(scope)[1] !== projectId ||
    file.id !== id ||
    file.sha256 !== asset.sha256 ||
    file.size !== asset.byteLength ||
    !isDeepStrictEqual(file, attachment)
  )
    throw new Error("Invalid legacy Activity attachment");
  return { type: "attachment", scope, attachment: file, asset: { $asset: asset } };
};
export const activityMapping = (projectId: string, source: string, store: Store): CoreMapping => {
  const [type, id] = source.split("/");
  return {
    ...activityAddress(source),
    immutable: type !== "entry",
    value(raw, deleted) {
      if (deleted) throw new Error("Unexpected Activity tombstone");
      if (type === "entry") return entryValue(store, projectId, id!, raw);
      if (type === "attachment") return attachmentValue(projectId, id!, raw);
      if (Object.keys(raw).length !== 1 || typeof raw.id !== "string" || !digest.test(raw.id))
        throw new Error("Invalid Activity attachment key");
      return { type: "attachment-key", id: raw.id };
    },
  };
};

const verifyEntry = (store: Store, value: JsonObject) => {
  const entry = activityEntry(value);
  for (const attachment of entry.attachments) {
    const file = store.get(key(activityAttachmentId(attachment.id)));
    if (!file || file.val.scope !== value.scope || !isDeepStrictEqual(file.val.attachment, attachment))
      throw new Error("Unresolved legacy Activity attachment");
  }
  for (const id of [entry.replyToId, entry.implementationId, entry.reviewFinding?.reviewId]) {
    if (!id) continue;
    const target = store.get(key(activityEntryId(id)));
    if (!target || target.val.scope !== value.scope) throw new Error("Unresolved legacy Activity relationship");
  }
};
export const verifyActivity = (store: Store) => {
  let after: Cursor | undefined;
  do {
    const page = store.query({ kind, limit: 200, after });
    for (const { val } of page.rows) {
      if (val.type === "entry") verifyEntry(store, val);
      if (val.type === "attachment-key" && !store.get(key(activityAttachmentId(String(val.id)))))
        throw new Error("Missing Activity attachment");
    }
    after = page.next ?? undefined;
  } while (after);
};
