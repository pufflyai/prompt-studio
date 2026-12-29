export function cloudPreview(
  link: { url: string; expires_at: string },
  manager: string,
  workspaceId: string,
  name: string,
) {
  const deadline = Date.parse(link.expires_at);
  const prefix = `${manager}/v1/preview/${workspaceId}/${name}/${deadline}/`;
  if (
    !manager.startsWith("https://") ||
    !(deadline > Date.now()) ||
    typeof link.url !== "string" ||
    !link.url.startsWith(prefix) ||
    !/^[\w-]{43}$/.test(link.url.slice(prefix.length))
  )
    throw new Error(
      "Cloud did not return a stable preview link. Check that the deployment supports signed-in previews.",
    );
  return { workspaceId, url: link.url, expiresAt: link.expires_at };
}

/** The deadline in a stable signed-in preview URL, or undefined for any other URL. */
export function previewDeadline(url: string) {
  const link = URL.canParse(url) ? new URL(url) : undefined;
  if (link?.protocol !== "https:" || link.username || link.password || link.search || link.hash || link.href !== url)
    return;
  const deadline = /\/v1\/preview\/[a-f0-9-]{36}\/[\w-]+\/(\d{13})\/[\w-]{43}$/.exec(link.pathname)?.[1];
  return deadline ? Number(deadline) : undefined;
}
