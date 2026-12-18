// ADR 0178. Only the authenticated parent can fetch files in a top-level Cloud preview.
async function resource(path: string) {
  const url = new URL(path, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith("/v1/extensions/webviews/"))
    throw new Error("Expected a local extension asset.");
  const response = await fetch(url, { redirect: "error", credentials: "same-origin" });
  if (!response.ok) throw new Error(`Could not load preview extension (HTTP ${response.status}).`);
  return response;
}
async function asset(path: string, type: string) {
  const file = await (await resource(path)).blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file.slice(0, file.size, type));
  });
}
async function previewAssets(runtime: string, module: string, styles: string[]) {
  const [runtimeUrl, moduleUrl, css] = await Promise.all([
    resource(runtime).then((r) => r.text()),
    asset(module, "text/javascript"),
    Promise.all(styles.map((path) => asset(path, "text/css"))),
  ]);
  return {
    runtimeUrl: runtime,
    moduleUrl,
    styles: css,
    html: runtimeUrl.replace(/<link rel="modulepreload"[^>]+>/g, ""),
  };
}

export type FrameAssets = { runtimeUrl: string; moduleUrl: string; styles: string[]; html?: string };
export function withFrameAssets(
  assets: FrameAssets,
  connect: (assets: FrameAssets) => void,
  failed: (error: unknown) => void,
) {
  if (!document.querySelector('meta[name="pstdio-preview-assets"]')) return connect(assets);
  void previewAssets(assets.runtimeUrl, assets.moduleUrl, assets.styles).then(connect).catch(failed);
}
