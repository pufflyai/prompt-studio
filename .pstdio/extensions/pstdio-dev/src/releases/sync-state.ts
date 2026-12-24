import type { ExtensionContextBase } from "@pstdio/sdk/extensions";

export const HEALTH_SYNC_FILE = "releases/sync.json";

export const readRefresh = async (ctx: Pick<ExtensionContextBase, "extensionFiles" | "automation">) => {
  if (!ctx.extensionFiles || !(await ctx.extensionFiles.exists(HEALTH_SYNC_FILE))) return null;
  const saved = JSON.parse(await ctx.extensionFiles.readText(HEALTH_SYNC_FILE)) as
    | string
    | { id: string; releasesOnly: boolean };
  const { id, releasesOnly } = typeof saved === "string" ? { id: saved, releasesOnly: true } : saved;
  const run = await ctx.automation.get(id);
  return run ? { run, releasesOnly } : null;
};

export const readHealthSync = async (ctx: Parameters<typeof readRefresh>[0]) => (await readRefresh(ctx))?.run ?? null;
