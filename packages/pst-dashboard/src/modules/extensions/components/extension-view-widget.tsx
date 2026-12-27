import { Box, Center, Text } from "@chakra-ui/react";
import { sizesToContentHeight } from "pst-extensions/bridge/contract";
import { Suspense } from "react";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { lazyPanel } from "@/shared/components/lazy-panel";
import { WebviewLoading, webviewLoadingKind } from "@/shared/extensions/components/webview-loading";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import { getCachedDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { useStatusBarContext } from "@/workbench/public/extensions";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";

// Only a webview placement needs the dashboard bridge and its capability adapters.
const ExtensionWebviewFrame = lazyPanel(async () => ({
  default: (await import("@/shared/extensions/components/extension-webview-frame")).ExtensionWebviewFrame,
}));

const readProjectId = (value: unknown) => {
  const projectId = (value as { projectId?: unknown } | undefined)?.projectId;
  return typeof projectId === "string" ? projectId : undefined;
};

// The placement carries the View identity. The panel id identifies only the host
// chrome created for that placement and must not be used to recover its content.
export const resolveExtensionView = (
  input: Pick<WorkbenchPanelRenderInput, "instance" | "panel" | "workbench" | "viewId">,
) => {
  const projectId =
    readProjectId(input.instance.resource?.metadata) ??
    readProjectId(input.panel.config) ??
    getDashboardSelectedProjectId(input.workbench);
  if (!projectId) return undefined;
  const metadata = getCachedDashboardExtensionMetadata(projectId);
  const view = metadata?.views.find((candidate) => candidate.id === (input.viewId ?? input.instance.viewId));
  if (view?.body.kind !== "webview") return undefined;
  const extension = metadata?.extensions.find((candidate) => candidate.id === view.extensionId);
  return {
    extensionInstanceId: extension?.extensionInstanceId,
    installName: extension?.installName,
    projectId,
    view,
    slotKind: metadata?.settingsPanels.some(
      (panel) =>
        panel.id === input.instance.panelId &&
        panel.view.id === view.localId &&
        panel.view.extensionId === view.extensionId,
    )
      ? ("settings" as const)
      : ("panel" as const),
    webview: view.body.webview,
  };
};

export const ExtensionViewWidget = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const placementResource = input.instance.resource;
  const derived = resolveExtensionView(input);
  const status = input.panel.region === "status";
  const statusBarContext = useStatusBarContext((input.statusBar ?? status) ? input.workbench : undefined);

  if (!derived) {
    return (
      <Center h="full" minH="0" p="lg">
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          Extension view is unavailable.
        </Text>
      </Center>
    );
  }

  const { extensionInstanceId, installName, projectId, view, webview, slotKind } = derived;
  const embeddedSettings = Boolean(input.workbench.settings.getPanel(input.instance.panelId)?.parentPanelId);
  let sizing = input.sizing;
  if (status) sizing = "content-width";
  if (embeddedSettings) sizing = "content-height";
  const contentHeight = sizesToContentHeight(sizing);
  const loading = webviewLoadingKind(input.panel.region, contentHeight);

  return (
    <Box position="relative" w={status ? "max-content" : "full"} h={contentHeight ? "auto" : "full"} minH="0">
      <Box
        position={status || contentHeight ? "relative" : "absolute"}
        inset={status || contentHeight ? undefined : "0"}
        h={contentHeight ? "auto" : "full"}
      >
        <Suspense fallback={<WebviewLoading kind={loading} background="transparent" />}>
          <ExtensionWebviewFrame
            key={JSON.stringify([projectId, view.id])}
            visible={input.visible}
            sizing={sizing}
            statusWidget={input.statusBar ?? status}
            statusBarContext={statusBarContext}
            loading={loading}
            extensionId={view.extensionId}
            extensionInstanceId={extensionInstanceId}
            installName={installName}
            projectId={projectId}
            resource={placementResource}
            placement={input.instance}
            textTarget={input.textTarget}
            terminal={input.workbench.terminal}
            title={resolveLocalizableString(
              view.title,
              view.extensionId,
              undefined,
              getRuntimeCollections(),
              projectId,
            )}
            webview={webview}
            webviewId={view.id}
            slotKind={slotKind}
            workbench={input.workbench}
          />
        </Suspense>
      </Box>
    </Box>
  );
};
