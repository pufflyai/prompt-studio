import { sizesToContentHeight } from "pstdio-extensions/bridge/contract";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { ExtensionWebviewFrame } from "@/shared/extensions/components/extension-webview-frame";
import { webviewLoadingKind } from "@/shared/extensions/components/webview-loading";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import { getCachedDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { useStatusBarContext } from "../../../workbench/extension-host/bridge/use-status-bar-context";
import type { WorkbenchPanelRenderInput } from "../../../workbench/model";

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
      <div
        className="dashboard-row"
        style={{ justifyContent: "center", height: "100%", minHeight: 0, padding: "var(--pstdio-space-2xl)" }}
      >
        <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          Extension view is unavailable.
        </p>
      </div>
    );
  }

  const { extensionInstanceId, installName, projectId, view, webview, slotKind } = derived;
  const embeddedSettings = Boolean(input.workbench.settings.getPanel(input.instance.panelId)?.parentPanelId);
  let sizing = input.sizing;
  if (status) sizing = "content-width";
  if (embeddedSettings) sizing = "content-height";
  const contentHeight = sizesToContentHeight(sizing);

  return (
    <div
      style={{
        position: "relative",
        width: status ? "max-content" : "100%",
        height: contentHeight ? "auto" : "100%",
        minHeight: 0,
      }}
    >
      <div
        style={{
          position: status || contentHeight ? "relative" : "absolute",
          inset: status || contentHeight ? undefined : 0,
          height: contentHeight ? "auto" : "100%",
        }}
      >
        <ExtensionWebviewFrame
          key={JSON.stringify([projectId, view.id])}
          visible={input.visible}
          sizing={sizing}
          statusBarContext={statusBarContext}
          loading={webviewLoadingKind(input.panel.region, contentHeight)}
          extensionId={view.extensionId}
          extensionInstanceId={extensionInstanceId}
          installName={installName}
          projectId={projectId}
          resource={placementResource}
          placement={input.instance}
          textTarget={input.textTarget}
          terminal={input.workbench.terminal}
          title={resolveLocalizableString(view.title, view.extensionId, undefined, getRuntimeCollections(), projectId)}
          webview={webview}
          webviewId={view.id}
          slotKind={slotKind}
          workbench={input.workbench}
        />
      </div>
    </div>
  );
};
