import type { RecordKindDeclarations } from "pstdio-api-contracts/extension-kernel";
import type { NormalizedExtension } from "../../types/runtime";
import { isRecord } from "./accumulator";

/** A declaration admits exactly one owner-local kind to the read-only skill catalog. */
export const validateRecordsSkill = (ext: NormalizedExtension, contribution: Record<string, unknown>) => {
  if (ext.extensionApiMode?.storage !== "records") throw new Error("Records skills require the Records extension API");
  const { from } = contribution;
  if (
    !isRecord(from) ||
    Object.keys(from).length !== 1 ||
    !isRecord(from.records) ||
    Object.keys(from.records).length !== 1
  )
    throw new Error("Use from.records.kind for a Records skill contribution");
  if (["source", "title", "description"].some((field) => field in contribution))
    throw new Error("Records skills read their content from the declared records, without a package source");
  const kind = from.records.kind;
  const storage = ext.definition.storage;
  const kinds: RecordKindDeclarations = storage && "kinds" in storage ? (storage.kinds ?? {}) : {};
  if (typeof kind !== "string" || !Object.hasOwn(kinds, kind))
    throw new Error("Skill record kind must be declared by this extension");
  if (!kinds[kind]?.indexes?.some((index) => index.equality?.length === 1 && index.equality[0] === "name"))
    throw new Error("Skill record kind requires a name equality index");
};
