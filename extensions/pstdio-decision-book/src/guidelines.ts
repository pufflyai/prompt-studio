import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { readProjectText } from "./repository";

export const GUIDANCE_PATH = "docs/guidance";
/** One guide for people and agents who work in this project. The file is the only copy. */
export interface Guideline {
  id: string;
  number: string;
  title: string;
  when?: string;
  content: string;
}
async function guideNames(root: string) {
  try {
    const names = await readdir(join(root, GUIDANCE_PATH));
    return names.filter((name) => /^\d+-.+\.md$/.test(name)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
// AGENTS.md lists when each guide applies.
const usesIn = (index: string) =>
  new Map(
    [...index.matchAll(/\]\(docs\/guidance\/([^)#]+)\.md\)\s*\|\s*([^|\n]+?)\s*\|/g)].map(([, id, when]) => [id, when]),
  );
export async function readGuidelines(root: string): Promise<Guideline[]> {
  const names = await guideNames(root);
  if (!names.length) return [];
  const uses = usesIn((await readProjectText(root, "AGENTS.md")) ?? "");
  return Promise.all(
    names.map(async (name) => {
      const id = name.slice(0, -".md".length);
      const content = (await readProjectText(root, `${GUIDANCE_PATH}/${name}`)) ?? "";
      const when = uses.get(id);
      return {
        id,
        number: id.split("-")[0],
        title: /^# (.+)$/m.exec(content)?.[1].trim() ?? id,
        ...(when && { when }),
        content,
      };
    }),
  );
}
