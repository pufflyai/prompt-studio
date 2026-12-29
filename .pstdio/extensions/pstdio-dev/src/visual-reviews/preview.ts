export interface Preview {
  workspaceId: string;
  url: string;
  expiresAt: string;
}

// Only accept the stable, signed-in link returned by Cloud Control's preview open command.
export const readPreview = (value?: Preview, expectedManager?: string) => {
  if (!value || typeof value.url !== "string" || typeof value.expiresAt !== "string") return;
  const { workspaceId, expiresAt, url } = value;
  const deadline = Date.parse(expiresAt);
  if (!Number.isFinite(deadline) || typeof workspaceId !== "string" || !/^[a-f0-9-]{36}$/.test(workspaceId)) return;
  if (!URL.canParse(url)) return;
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) return;
  const [manager, key, extra] = url.split(`/v1/preview/${workspaceId}/web/${deadline}/`);
  if (!manager || !key || extra !== undefined || !/^[\w-]{43}$/.test(key)) return;
  if (expectedManager !== undefined && manager !== expectedManager) return;
  return { workspaceId, expiresAt, url };
};
