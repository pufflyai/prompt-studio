import {
  definePage,
  definePlacement,
  defineView,
  packageAsset,
  qualifyRef,
  serializePageUrl,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { canvasResource } from "./resource";

export { canvasResource } from "./resource";
export const canvasView = defineView({
  id: "canvas",
  title: "UI Canvas",
  icon: canvasResource.icon,
  body: {
    kind: "webview",
    entry: packageAsset("./view/main.tsx", import.meta.url),
    capabilities: [
      "resources.live",
      "account.read",
      "commands.execute",
      "commands.stream",
      "clipboard.write",
      "navigation.open",
      "preferences.get",
      "preferences.set",
    ],
  },
});
export const canvasPanel = definePlacement({
  id: "canvas-tabs",
  mode: workbenchModes.project,
  region: "side",
  mountStrategy: "keep-mounted",
  item: { kind: "binding", binding: { kinds: [canvasResource.ref], view: canvasView.ref } },
});
export const homePage = definePage({
  id: "canvases",
  title: "UI Canvas",
  icon: canvasResource.icon,
  path: "canvases",
  mode: workbenchModes.project,
  view: canvasView.ref,
});
export const canvasPage = definePage({
  id: "canvas",
  title: "UI Canvas",
  icon: canvasResource.icon,
  path: "canvases/design",
  mode: workbenchModes.project,
  resource: { kinds: [canvasResource.ref] },
  parent: homePage.ref,
  view: canvasView.ref,
  reuseViewForResources: true,
  panelView: canvasPanel.ref,
});
export const canvasTarget = (id: string, label: string, projectId?: string) => ({
  kind: "page" as const,
  page: canvasPage.ref,
  resource: {
    type: canvasResource.id,
    id,
    label,
    icon: canvasResource.icon,
    ...(projectId ? { projectId, extensionId: "pstdio.canvas" } : {}),
  },
});
export const canvasUrl = (projectId: string, id: string) =>
  serializePageUrl({
    projectId,
    page: { ...canvasPage, ref: qualifyRef("pstdio.canvas", canvasPage.ref) },
    resource: { type: canvasResource.id, id, projectId, extensionId: "pstdio.canvas" },
  });
