import { ExtensionCatalogAssetError } from "../extension-asset-catalog";
import { requestHash } from "../records/identity";
import type { SkillContext } from "./types";

const scope = (context: SkillContext) =>
  requestHash([context.projectId, context.snapshot.generation, context.units.map((unit) => unit.id).sort()]);
export const skillCursor = (context: SkillContext, unit: number, after?: string) =>
  Buffer.from(JSON.stringify({ scope: scope(context), unit, ...(after && { after }) })).toString("base64url");
export const readSkillCursor = (context: SkillContext, cursor?: string) => {
  if (!cursor) return { unit: 0, after: undefined as string | undefined };
  try {
    if (cursor.length > 32_768) throw new Error();
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      value.scope !== scope(context) ||
      !Number.isInteger(value.unit) ||
      value.unit < 0 ||
      value.unit >= context.units.length ||
      (value.after !== undefined && typeof value.after !== "string")
    )
      throw new Error();
    return { unit: value.unit as number, after: value.after as string | undefined };
  } catch {
    throw new ExtensionCatalogAssetError("Skill catalog changed or its cursor is invalid; read it again");
  }
};
