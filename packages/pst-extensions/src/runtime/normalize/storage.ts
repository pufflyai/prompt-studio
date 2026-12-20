import type { StorageLogDefinition, StorageTextDeclaration } from "pst-api-contracts/extension-host";
import { type ExtensionApiMode, recordsExtensionApi } from "pst-api-contracts/extension-host";
import type { RecordKindDeclaration, RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import { normalizeStorageReadModels } from "./storage-read-models";

const object = (input: unknown, keys: string[]) => {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Storage declaration must be an object");
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((key) => !keys.includes(key))) throw new Error("Unknown storage declaration field");
  return value;
};
const text = (input: unknown) => {
  if (typeof input !== "string" || !input || input.includes("\0")) throw new Error("Log names must be nonempty text");
  return input;
};
const textFields = (input: unknown) => {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error("Collaborative text declarations must be an array");
  return input.map((input) => {
    const value = object(input, ["prefix", "fields"]);
    if (typeof value.prefix !== "string" || !Array.isArray(value.fields) || !value.fields.length)
      throw new Error("Collaborative text requires a prefix and JSON Pointer fields");
    const fields = value.fields.map((field: unknown) => {
      if (typeof field !== "string" || (field !== "" && (!field.startsWith("/") || /~(?![01])/u.test(field))))
        throw new Error("Collaborative text fields use JSON Pointer addresses");
      return field;
    });
    if (new Set(fields).size !== fields.length) throw new Error("Collaborative text fields must be unique");
    return { prefix: value.prefix, fields } satisfies StorageTextDeclaration;
  });
};
const log = (input: unknown) => {
  const value = typeof input === "string" ? { name: input } : object(input, ["name", "writer", "keep"]);
  const name = text(value.name);
  const writer = value.writer ?? "project";
  if (writer !== "project" && writer !== "device") throw new Error("Log writer must be project or device");
  if (value.keep === undefined) return { name, writer } satisfies StorageLogDefinition;
  const keep = object(value.keep, ["days"]);
  if (typeof keep.days !== "number" || !Number.isFinite(keep.days) || keep.days <= 0)
    throw new Error("Log retention days must be positive");
  return { name, writer, keep: { days: keep.days } } satisfies StorageLogDefinition;
};
const pointer = (value: unknown) => {
  if (typeof value !== "string" || !value.startsWith("/") || /~(?![01])/u.test(value) || value.includes("\0"))
    throw new Error("Collaborative text fields use nonempty JSON Pointer addresses");
  return value;
};
const fieldList = (input: unknown) => {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error("Record index fields must be an array");
  const fields = input.map((value) => {
    if (typeof value !== "string" || !value || value.includes("\0")) throw new Error("Invalid record index field");
    return value;
  });
  if (new Set(fields).size !== fields.length) throw new Error("Record index fields must be unique");
  return fields;
};
const recordUpgrade = (input: unknown) => {
  if (input === undefined) return undefined;
  const raw = object(input, ["prefix", "kv", "collection"]);
  if (raw.collection !== undefined) {
    if (
      typeof raw.collection !== "string" ||
      !raw.collection ||
      raw.collection.includes("\0") ||
      raw.kv !== undefined ||
      raw.prefix !== undefined
    )
      throw new Error("An upgrade collection must be a single nonempty name");
    return { collection: raw.collection } satisfies RecordKindDeclaration["upgrade"];
  }
  if (raw.kv === true && raw.prefix === undefined) return { kv: true } satisfies RecordKindDeclaration["upgrade"];
  if (typeof raw.prefix === "string" && raw.kv === undefined)
    return { prefix: raw.prefix } satisfies RecordKindDeclaration["upgrade"];
  throw new Error("Record upgrade requires prefix, collection or kv:true");
};
const recordKind = (input: unknown) => {
  const value = object(input, ["indexes", "text", "refs", "upgrade"]);
  if (value.indexes !== undefined && !Array.isArray(value.indexes)) throw new Error("Record indexes must be an array");
  const indexes = (value.indexes as unknown[] | undefined)?.map((input) => {
    const index = object(input, ["equality", "orderBy"]);
    const equality = fieldList(index.equality);
    const orderBy = fieldList(index.orderBy);
    if (!equality.length && !orderBy.length) throw new Error("Record indexes require fields");
    if (new Set([...equality, ...orderBy]).size !== equality.length + orderBy.length)
      throw new Error("Record index fields must be unique");
    return { ...(equality.length && { equality }), ...(orderBy.length && { orderBy }) };
  });
  if (value.text !== undefined && !Array.isArray(value.text)) throw new Error("Record text must be an array");
  const fields = (value.text as unknown[] | undefined)?.map(pointer);
  if (fields && new Set(fields).size !== fields.length) throw new Error("Record text fields must be unique");
  if (value.refs !== undefined && (typeof value.refs !== "string" || !value.refs || value.refs.includes("\0")))
    throw new Error("Record refs must name a field");
  const upgrade = recordUpgrade(value.upgrade);
  return {
    ...(indexes && { indexes }),
    ...(fields && { text: fields }),
    ...(typeof value.refs === "string" && { refs: value.refs }),
    ...(upgrade && { upgrade }),
  } satisfies RecordKindDeclaration;
};
const kinds = (input: unknown) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Record kinds must be an object");
  const declarations: RecordKindDeclarations = Object.fromEntries(
    Object.entries(input).map(([name, value]) => {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) throw new Error("Record kinds use owner-relative names");
      return [name, recordKind(value)];
    }),
  );
  const sources = new Set<string>();
  for (const { upgrade } of Object.values(declarations)) {
    if (!upgrade?.collection) continue;
    if (sources.has(upgrade.collection)) throw new Error("A collection must have only one upgrade target");
    sources.add(upgrade.collection);
  }
  return declarations;
};

export const normalizeStorageDeclaration = (input: unknown, mode: ExtensionApiMode = recordsExtensionApi) => {
  if (input === undefined) return undefined;
  if (mode.storage === "records") {
    const value = object(input, ["kinds", "readModels"]);
    const declarations = value.kinds === undefined ? {} : kinds(value.kinds);
    const readModels = normalizeStorageReadModels(value.readModels, declarations);
    return { kinds: declarations, ...(readModels !== undefined && { readModels }) };
  }
  const value = object(input, ["records", "logs"]);
  const records = value.records === undefined ? undefined : { text: textFields(object(value.records, ["text"]).text) };
  if (value.logs !== undefined && !Array.isArray(value.logs)) throw new Error("Logs must be an array");
  const logs = ((value.logs ?? []) as unknown[]).map(log);
  if (new Set(logs.map((log) => log.name)).size !== logs.length) throw new Error("Log names must be unique");
  return { ...(records && { records }), logs };
};
