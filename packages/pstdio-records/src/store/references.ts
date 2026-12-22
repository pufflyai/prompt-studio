import { valueAt } from "../core/paths";
import type { Json, JsonObject, KindSchema } from "../core/types";
import type { RefRow } from "./types";

export const references = (id: string, value: JsonObject, definition?: KindSchema) => {
  const refs = new Map<string, RefRow>();
  const add = (role: string, dst: string) => refs.set(JSON.stringify([role, dst]), { src: id, role, dst });
  const links = definition?.refs ? valueAt(value, definition.refs) : undefined;
  if (links && typeof links === "object" && !Array.isArray(links)) {
    for (const [key, link] of Object.entries(links)) {
      const separator = key.indexOf(":");
      if (link && separator > 0 && separator < key.length - 1) add(key.slice(0, separator), key.slice(separator + 1));
    }
  }
  const pending: Json[] = [value];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    if (Array.isArray(node)) {
      pending.push(...node);
      continue;
    }
    const asset = node.$asset;
    if (
      asset &&
      typeof asset === "object" &&
      !Array.isArray(asset) &&
      typeof asset.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(asset.sha256)
    ) {
      add("asset", `sha256:${asset.sha256}`);
    }
    pending.push(...Object.values(node));
  }
  return [...refs.values()];
};
