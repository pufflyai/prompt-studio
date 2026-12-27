import type { Database } from "bun:sqlite";
import { restoreDocumentFields, separateDocumentFields, visibleStates } from "../core/document-fields";
import { isUnder } from "../core/paths";
import { indexedMetadataPaths } from "../core/query-shape";
import type { JsonObject, KindSchema, RecordState, Save } from "../core/types";
import { decodeTexts } from "./codec";
import { DocumentFiles } from "./document-files";

type DocumentData = {
  fields: Record<string, string>;
  canonical?: Record<string, string>;
  texts: Record<string, string>;
};

type StoredSave = Save | { documentFile: string };

/** Hydrate only selected rows. Metadata predicates and seeks continue to use items.val directly. */
export const visibleJson = "CASE WHEN typeof(texts)='text' THEN document_value(val,texts) ELSE val END";

// Keep the document file authoritative. Mirror just the fields needed by SQLite expression indexes.
const indexValue = (value: JsonObject, fields: DocumentData["fields"], paths: string[]) => {
  const projection: Record<string, string> = {};
  for (const [path, text] of Object.entries(fields))
    projection[path] = paths.some((index) => path === index || isUnder(path, index)) ? text : "";
  return JSON.stringify(restoreDocumentFields(value, projection));
};

export class DocumentStorage extends DocumentFiles {
  constructor(path: string, db: Database) {
    super(path, db);
    db.function("document_value", { directOnly: true }, (val: string, ref: string) => {
      const data: DocumentData = this.read(ref);
      return JSON.stringify(restoreDocumentFields(JSON.parse(val), data.fields));
    });
    db.function("document_index_value", { directOnly: true }, (val: string, ref: string, paths: string) => {
      const data: DocumentData = this.read(ref);
      return indexValue(JSON.parse(val), data.fields, JSON.parse(paths));
    });
  }

  split(record: RecordState, definition?: KindSchema) {
    const visible = separateDocumentFields(record.val, visibleStates(record));
    const texts = record.texts ?? {};
    const canonical = record.canon ? separateDocumentFields(record.canon, texts) : undefined;
    const external = Object.keys(texts).length || Object.keys(visible.fields).length;
    return {
      val: external
        ? indexValue(visible.value, visible.fields, indexedMetadataPaths(definition))
        : JSON.stringify(visible.value),
      canon: canonical ? JSON.stringify(canonical.value) : null,
      texts: external ? this.write({ fields: visible.fields, canonical: canonical?.fields, texts }) : null,
    };
  }

  restore(row: { val: string; canon: string | null; texts: Uint8Array | string | null }) {
    const val = JSON.parse(row.val);
    const canon = row.canon ? JSON.parse(row.canon) : null;
    if (typeof row.texts !== "string") return { val, canon, texts: decodeTexts(row.texts) };
    const data: DocumentData = this.read(row.texts);
    restoreDocumentFields(val, data.fields);
    if (canon && data.canonical) restoreDocumentFields(canon, data.canonical);
    return { val, canon, texts: data.texts };
  }

  storeSave(save: Save) {
    return save.changes.some((change) => change.text && Object.keys(change.text).length)
      ? { documentFile: this.write(save) }
      : save;
  }

  loadSave(value: StoredSave) {
    const save: Save = "documentFile" in value ? this.read(value.documentFile) : value;
    return save;
  }

  loadDetail(json: string) {
    const detail = JSON.parse(json);
    if (typeof detail?.save?.documentFile === "string") detail.save = this.loadSave(detail.save);
    return detail as unknown;
  }
}
