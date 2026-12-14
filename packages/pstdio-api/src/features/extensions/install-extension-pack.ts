import { currentPackMembers } from "./retired-extensions";

/** Each member uses its caller's ordinary install/enable operation, including retries and permissions. */
export const installExtensionPack = async (
  name: string,
  install: (name: string) => Promise<{ id: string; extensionPack?: readonly string[] }>,
) => {
  const completed = new Set<string>();
  const visit = async (name: string, ancestors: readonly string[]): Promise<string> => {
    if (ancestors.includes(name)) throw new Error(`Extension pack cycle: ${[...ancestors, name].join(" → ")}`);
    if (completed.has(name)) return name;
    if (ancestors.length >= 16 || completed.size >= 1000) throw new Error("Extension pack exceeds installation limits");
    const source = await install(name);
    if (ancestors.includes(source.id)) throw new Error(`Extension pack cycle includes ${source.id}`);
    for (const member of currentPackMembers(source.id, source.extensionPack ?? []))
      await visit(member, [...ancestors, source.id]);
    completed.add(source.id);
    return source.id;
  };
  return visit(name, []);
};
