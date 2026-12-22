import type { Json, JsonObject } from "./types";

const isPlainObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

const esc = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");
const unesc = (k: string) => k.replace(/~1/g, "/").replace(/~0/g, "~");

export const joinPath = (...keys: string[]) => keys.map((k) => `/${esc(k)}`).join("");
export const splitPath = (p: string) => (p === "" ? [] : p.slice(1).split("/").map(unesc));

/** Asset identities, arrays, scalars and empty objects are leaves; ordinary maps retain per-field merging. */
export function flatten(obj: JsonObject, prefix = "", out: Record<string, Json> = {}) {
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    const p = `${prefix}/${esc(key)}`;
    if (key !== "$asset" && isPlainObject(v) && Object.keys(v).length > 0) flatten(v, p, out);
    else out[p] = v;
  }
  return out;
}

export function unflatten(flat: Record<string, Json>) {
  const root: JsonObject = {};
  for (const p in flat) {
    const keys = splitPath(p);
    let node: JsonObject = root;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      const next = Object.hasOwn(node, k) ? node[k] : undefined;
      if (!isPlainObject(next))
        Object.defineProperty(node, k, { value: {}, enumerable: true, writable: true, configurable: true });
      node = node[k] as JsonObject;
    }
    Object.defineProperty(node, keys[keys.length - 1], {
      value: flat[p],
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return root;
}

export const ancestors = (p: string) => {
  const out: string[] = [];
  let i = p.lastIndexOf("/");
  while (i > 0) {
    p = p.slice(0, i);
    out.push(p);
    i = p.lastIndexOf("/");
  }
  return out;
};

export const isUnder = (p: string, parent: string) => p.startsWith(parent) && p.charCodeAt(parent.length) === 47; // '/'

/** Remove `p` and everything under it, and any ancestor that is a leaf. */
export function clearAt(flat: Record<string, Json>, p: string) {
  delete flat[p];
  for (const k in flat) if (isUnder(k, p)) delete flat[k];
  for (const a of ancestors(p)) delete flat[a];
}

const same = (a: Json | undefined, b: Json | undefined) =>
  a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/** Changes needed to turn `before` into `after`, at leaf granularity. */
export function diff(before: JsonObject, after: JsonObject, skip?: Set<string>) {
  const a = flatten(before);
  const b = flatten(after);
  const set: Record<string, Json> = {};
  const unset: string[] = [];
  for (const p in b) if (!skip?.has(p) && !same(a[p], b[p])) set[p] = b[p];
  for (const p in a) {
    if (p in b || skip?.has(p)) continue;
    // Removed leaf: skip if a new leaf replaces it from above or below.
    let covered = false;
    for (const anc of ancestors(p)) if (anc in set) covered = true;
    if (!covered) unset.push(p);
  }
  return { set, unset };
}

/** Index declarations accept pointers as well as the existing dotted path syntax. */
export const fieldKeys = (field: string) => {
  if (field.startsWith("/")) return splitPath(field);
  return field.replace(/^\$\./, "").split(".");
};

export const valueAt = (value: JsonObject, field: string) => {
  let node: Json | undefined = value;
  for (const key of fieldKeys(field)) {
    if (!isPlainObject(node) || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
};
