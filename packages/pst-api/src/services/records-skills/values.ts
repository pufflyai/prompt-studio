import { assertSafePathSegment } from "@pstdio/sdk/data";
import { assetReferenceSchema } from "pst-api-contracts";
import { z } from "zod";
import { ExtensionCatalogAssetError } from "../extension-asset-catalog";

// The upgrade maps legacy project skills to this owner and kind.
export const projectSkillOwner = "pstdio.skill-browser";

const fileSchema = z.union([z.string(), z.object({ $asset: assetReferenceSchema }).strict()]);
const itemSchema = z.object({
  name: z.string().min(1),
  title: z.string().optional(),
  description: z.string(),
  files: z.record(z.string(), fileSchema),
});
export class InvalidRecordSkill extends Error {}
export class StaleRecordSkill extends ExtensionCatalogAssetError {}

export const parseRecordSkill = (input: unknown) => {
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) throw new InvalidRecordSkill("Skill content has an invalid shape");
  const skill = parsed.data;
  try {
    assertSafePathSegment(skill.name);
  } catch {
    throw new InvalidRecordSkill("Skill name must be a safe directory name");
  }
  if (!skill.name.trim() || !Object.hasOwn(skill.files, "SKILL.md"))
    throw new InvalidRecordSkill("Skill needs a name and a root SKILL.md file");
  const paths = new Set<string>();
  for (const path of Object.keys(skill.files)) {
    const components = path.split("/");
    if (/^[A-Za-z]:|\\/.test(path)) throw new InvalidRecordSkill("Skill file paths must be relative");
    try {
      components.forEach(assertSafePathSegment);
    } catch {
      throw new InvalidRecordSkill("Skill file paths must be relative without traversal");
    }
    const identity = path.normalize("NFC").toLowerCase();
    if (paths.has(identity)) throw new InvalidRecordSkill("Skill file paths collide on a supported filesystem");
    paths.add(identity);
  }
  const orderedPaths = [...paths].sort();
  for (let index = 1; index < orderedPaths.length; index++)
    if (orderedPaths[index]!.startsWith(`${orderedPaths[index - 1]!}/`))
      throw new InvalidRecordSkill("Skill file path also names a directory");
  return skill;
};
