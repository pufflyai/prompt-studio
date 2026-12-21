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
