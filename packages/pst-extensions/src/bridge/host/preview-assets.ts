import { EXTENSION_WEBVIEW_PATH_PREFIX, parseExtensionWebviewPath } from "pst-api-contracts/extension-host";

export type FrameAssets = { runtimeUrl: string; moduleUrl: string; styles: string[] };

// The parent holds the preview cookie. The opaque guest only receives URLs for its signed webview.
export async function previewAssets(
  assets: FrameAssets,
  origin: string,
  send: (path: string, init: RequestInit) => Promise<Response>,
) {
  const runtime = new URL(assets.runtimeUrl, origin);
  const grant = parseExtensionWebviewPath(runtime.pathname);
  if (runtime.origin !== origin || grant?.resource !== "runtime" || !/^[\w-]{43}$/.test(grant.capability))
    throw new Error("Expected a local extension runtime.");
  const response = await send(`/.pc/frames/${grant.capability}`, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
  });
  if (response.status !== 201) throw new Error(`Could not authorize preview frame (HTTP ${response.status}).`);
  const { path } = (await response.json()) as { path: string };
  if (typeof path !== "string" || !/^\/\.pc\/frames\/[\w-]{43}\/$/.test(path))
    throw new Error("Invalid preview frame path.");
  const prefix = `${EXTENSION_WEBVIEW_PATH_PREFIX}${grant.capability}/`;
  const scoped = (value: string) => {
    const url = new URL(value, origin);
    if (url.origin !== origin || !url.pathname.startsWith(prefix)) throw new Error("Expected the same webview grant.");
    return origin + path + url.pathname.slice(prefix.length) + url.search;
  };
  return {
    runtimeUrl: scoped(assets.runtimeUrl),
    moduleUrl: scoped(assets.moduleUrl),
    styles: assets.styles.map(scoped),
  };
}

export function withFrameAssets(
  assets: FrameAssets,
  connect: (assets: FrameAssets) => void,
  failed: (error: unknown) => void,
) {
  if (!document.querySelector('meta[name="pstdio-preview-assets"]')) return connect(assets);
  void previewAssets(assets, location.origin, fetch).then(connect).catch(failed);
}
