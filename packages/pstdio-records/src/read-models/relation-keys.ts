import { ReadModelError } from "./errors";
import type { ModelField } from "./types";

/** The extension declares its prefix; Core only verifies this reversible component codec. */
type ItemKey = Extract<NonNullable<ModelField["derive"]>, { kind: "itemKey" }>;
export type ItemCodec = ItemKey["codec"];

export const modelItemComponent = (value: string, codec: ItemCodec) => {
  if (codec === "project-collection-v1") return `${JSON.stringify(value)}]`;

  let encoded = "";
  for (let i = 0; i < value.length; i++) encoded += value.charCodeAt(i).toString(16).padStart(4, "0");
  return encoded;
};
export const modelItemKey = (id: string, { prefix, codec }: Pick<ItemKey, "prefix" | "codec">) => {
  if (!id.startsWith(prefix)) return undefined;
  const suffix = id.slice(prefix.length);
  if (codec === "project-collection-v1") {
    if (!suffix.endsWith("]")) return undefined;
    try {
      const value: unknown = JSON.parse(suffix.slice(0, -1));
      return typeof value === "string" && modelItemComponent(value, codec) === suffix ? value : undefined;
    } catch {
      return undefined;
    }
  }
  if (suffix.length % 4 || !/^(?:[0-9a-f]{4})*$/.test(suffix)) return undefined;
  let value = "";
  for (let i = 0; i < suffix.length; i += 4) value += String.fromCharCode(Number.parseInt(suffix.slice(i, i + 4), 16));
  return modelItemComponent(value, codec) === suffix ? value : undefined;
};
export const validateItemKey = (field: ModelField) => {
  if (field.derive?.kind !== "itemKey") return;
  if (
    field.type !== "string" ||
    field.role !== "key" ||
    (field.derive.codec !== "utf16hex-v1" && field.derive.codec !== "project-collection-v1") ||
    typeof field.derive.prefix !== "string" ||
    !field.derive.prefix ||
    field.derive.prefix.includes("\0")
  )
    throw new ReadModelError("model_input_invalid", "An item key needs its admitted scalar prefix and codec");
};
