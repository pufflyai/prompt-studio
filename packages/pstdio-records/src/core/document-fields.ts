import { splitPath } from "./paths";
import { matchesText } from "./text";
import type { Json, JsonObject, RecordState } from "./types";

type Fields = Record<string, string>;

// Retain each field's key, nesting and position. Never follow inherited properties or array indexes.
const replaceStrings = (value: JsonObject, paths: string[], replace: (path: string, text: string) => string) => {
  for (const path of paths) {
    const keys = splitPath(path);
    const last = keys.pop();
    if (last === undefined) continue;
    let node: JsonObject | undefined = value;
    for (const key of keys) {
      if (!node || !Object.hasOwn(node, key)) {
        node = undefined;
        break;
      }
      const child: Json = node[key];
      if (!child || typeof child !== "object" || Array.isArray(child)) {
        node = undefined;
        break;
      }
      node = child;
    }
    if (node && Object.hasOwn(node, last) && typeof node[last] === "string") node[last] = replace(path, node[last]);
  }
};

export const separateDocumentFields = (value: JsonObject, states: Fields) => {
  const fields: Fields = {};
  const paths = Object.keys(states);
  if (!paths.length) return { value, fields };
  const metadata = structuredClone(value);
  replaceStrings(metadata, paths, (path, text) => {
    // A replacement may have left an older graph under the same path.
    if (!matchesText(states[path], text)) return text;
    fields[path] = text;
    return "";
  });
  return { value: metadata, fields };
};

export const visibleStates = (record: RecordState) => (record.canon && record.optimisticTexts) || record.texts || {};

export const restoreDocumentFields = (value: JsonObject, fields: Fields) => {
  replaceStrings(value, Object.keys(fields), (path) => fields[path]);
  return value;
};
