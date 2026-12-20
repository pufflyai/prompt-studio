import type { JsonObject, JsonValue, RecordView } from "@pstdio/sdk/extensions";
import { deriveTitle } from "../utils/derive-title";
import type { StoredTicketRecord } from "./ticket-tag-storage";

const object = (value: JsonValue | undefined): value is JsonObject =>
  !!value && typeof value === "object" && !Array.isArray(value);
const child = (path: string, key: string) => `${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
const own = (source: JsonObject, key: string) => (Object.hasOwn(source, key) ? source[key] : undefined);

// Only send the changed selection leaves. A shared timestamp or selection
// type can lose its race without discarding a different option on this device.
export const selectionEdit = (record: RecordView, previous: StoredTicketRecord, next: JsonObject) => {
  const before = previous as unknown as JsonObject;
  if (!next.tagSelections || JSON.stringify(next.tagSelections) === JSON.stringify(before.tagSelections)) return;
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (key === "tagSelections" || key === "updatedAt") continue;
    // Titles from unchanged Markdown are derived on read. Do not silently
    // rewrite the title document when only a tag changed.
    if (key === "title" && previous.content && next.title === deriveTitle(previous.content)) continue;
    if (before[key] !== next[key] && JSON.stringify(before[key]) !== JSON.stringify(next[key])) return;
  }
  const prefix = record.kind === "tickets" ? "/value" : "";
  const set: JsonObject = Object.create(null);
  const unset: string[] = [];
  const diff = (path: string, a: JsonValue | undefined, b: JsonValue | undefined) => {
    if (a === b) return;
    if (b === undefined) unset.push(path);
    else if (object(b)) {
      const prior = object(a) ? a : {};
      for (const key of new Set([...Object.keys(prior), ...Object.keys(b)])) {
        diff(child(path, key), own(prior, key), own(b, key));
      }
    } else set[path] = b;
  };
  diff(`${prefix}/tagSelections`, before.tagSelections, next.tagSelections);
  diff(`${prefix}/updatedAt`, before.updatedAt, next.updatedAt);
  return { id: record.id, kind: record.kind, set, unset };
};
