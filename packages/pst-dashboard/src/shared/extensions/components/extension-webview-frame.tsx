import { Center, Text } from "@chakra-ui/react";
import type { ResourceRef, StatusBarContext } from "@pstdio/sdk/extensions";
import { getThemePreferenceMode, useThemePreference } from "@pstdio/ui";
import type { NativeDocumentTarget } from "pst-api-contracts";
import { parseExtensionWebviewPath } from "pst-api-contracts/extension-host";
import type { WebviewSizing } from "pst-extensions/bridge/contract";
import { createHostEventPublisher } from "pst-extensions/bridge/host";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import i18n from "@/i18n";
import { buildAbsoluteApiUrl, getApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getPerformanceDiagnosticsAdapter } from "@/shared/app/performance-diagnostics";
import { useActionError } from "@/shared/components/use-action-error";
import { getExtensionTranslationContext, resolveLocalizableString } from "@/shared/extensions/extension-localization";
import {
  createExtensionWebviewHostCapabilities,
  getBridgeWebviewHostEventPublisher,
  isWorkbenchWebviewReadCommand,
  type WebviewFrameVisibility,
} from "@/workbench/public/extensions";
import type { WorkbenchCore, WorkbenchPanelInstance, WorkbenchTerminalController } from "@/workbench/public/index";
import {
  type ExtensionCommandEvent,
  publishExtensionCommandEvent,
  subscribeToExtensionCommandFeed,
} from "../extension-webview-broadcast";
import { createDashboardExtensionWebviewAdapters } from "../extension-webview-capabilities";
import { usePausedExtensions } from "../paused-extensions";
import { useExecuteExtensionCommand, useProjectExtensions } from "../use-project-extensions";
import { useDashboardQueryScope } from "../use-query-scope";
import { useWebviewPageProps } from "../use-webview-page-props";
import { createDashboardWebviewCommandQueries } from "../webview-command-queries";
import { createDashboardWebviewNotices } from "../webview-notices";
import { createDashboardOwnedPreferences } from "../webview-owned-preferences";
import { authorizedWebviewQuerySeeds } from "../webview-query-seeds";
import { createDashboardWebviewSettingsAdapter } from "../webview-service-adapters";
import { createDashboardWebviewServiceQueries } from "../webview-service-queries";
import { getCachedDashboardExtensionMetadata } from "../workbench-extension-contributions";
import { createFrameCommandAdapters, webviewCommandSlot } from "./extension-webview-command";
import { BridgedWebviewSurface, StaticWebviewSurface, type WebviewDescriptor } from "./extension-webview-surfaces";
import { PausedExtensionView } from "./paused-extension-view";
import { StatusReloadNotice } from "./status-reload-notice";
import { useResourceLive } from "./use-resource-live";
import { useWebviewConnection } from "./use-webview-connection";
import { useWebviewExtensionReload } from "./use-webview-extension-reload";
import type { WebviewLoadingKind } from "./webview-loading";

interface ExtensionWebviewFrameProps {
  visible?: boolean;
  sizing?: WebviewSizing;
  statusWidget?: boolean;
  statusBarContext?: StatusBarContext;
  loading: WebviewLoadingKind;
  extensionId: string;
  extensionInstanceId?: string;
  installName?: string;
  projectId: string | undefined;
  resource?: ResourceRef;
  placement?: WorkbenchPanelInstance;
  textTarget?: NativeDocumentTarget;
  terminal?: WorkbenchTerminalController;
  title?: string;
  webview?: WebviewDescriptor;
  webviewId: string;
  slotKind?: "panel" | "settings";
  workbench?: WorkbenchCore;
}

const currentLocale = () => i18n.resolvedLanguage ?? i18n.language ?? "en";
const useWebviewLocale = () => {
  const [locale, setLocale] = useState(currentLocale);
  useEffect(() => {
    const onLanguageChanged = () => setLocale(currentLocale());
    i18n.on("languageChanged", onLanguageChanged);
    return () => i18n.off("languageChanged", onLanguageChanged);
  }, []);
  return locale;
};
const useWebviewVisibility = (visible = true): WebviewFrameVisibility => {
  const visibility = useRef({ visible });
  const [listeners] = useState(() => new Set<() => void>());
  useLayoutEffect(() => {
    if (visibility.current.visible === visible) return;
    visibility.current = { visible };
    for (const listener of listeners) listener();
  }, [listeners, visible]);
  return {
    isVisible: () => visibility.current.visible,
    capture: () => {
      const captured = visibility.current;
      return () => captured.visible && visibility.current === captured;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const useWebviewFeedback = (
  props: ExtensionWebviewFrameProps,
  extensions: Parameters<typeof useWebviewExtensionReload>[1],
) => {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const recovery = useWebviewExtensionReload(props.projectId, extensions, () => {
    surfaceRef.current?.querySelector("iframe")?.focus({ preventScroll: true });
  });
  const isStatusItem = props.sizing === "content-width";
  const { errorNotice, ...handlers } = useActionError("bottom", isStatusItem ? undefined : recovery.notice);
  const showNotice = (notice: { type?: "info" | "success" | "warning"; title?: string; description?: string }) => {
    if (!notice.title && !notice.description) return;
    props.workbench?.notifications.show({
      level: notice.type ?? "info",
      title: notice.title ?? notice.description!,
      message: notice.title ? notice.description : undefined,
    });
  };
  return {
    ...handlers,
    showNotice,
    surfaceRef,
    requireReload: recovery.requireReload,
    feedback: (
      <>
        {errorNotice}
        {isStatusItem && props.visible !== false && recovery.notice && (
          <StatusReloadNotice onDismiss={recovery.dismiss}>{recovery.notice}</StatusReloadNotice>
        )}
      </>
    ),
  };
};

type WebviewMountProps = Pick<ExtensionWebviewFrameProps, "visible" | "statusWidget" | "placement"> & {
  children: ReactNode;
};

// Check visibility after the lazy import resolves. An earlier open may have
// ended before the guest started. Connected guests keep their state when hidden.
export const WebviewMount = (props: WebviewMountProps) => {
  const ready =
    props.visible !== false || props.statusWidget === true || props.placement?.mountStrategy === "keep-mounted";
  const [started, setStarted] = useState(ready);
  if (!started && !ready) return null;
  if (!started) setStarted(true);
  return props.children;
};

export const ExtensionWebviewFrame = (props: ExtensionWebviewFrameProps) => (
  <WebviewMount visible={props.visible} statusWidget={props.statusWidget} placement={props.placement}>
    <ConnectedExtensionWebviewFrame {...props} />
  </WebviewMount>
);

const ConnectedExtensionWebviewFrame = (props: ExtensionWebviewFrameProps) => {
  const identity = props.placement?.placementIdentity;
  const connection = useWebviewConnection(props.workbench, identity);
  // The mounted surface stays warm while its adapters follow the current viewer generation.
  return (
    <ActiveExtensionWebviewFrame key={JSON.stringify([connection.key, props.projectId, props.webviewId])} {...props} />
  );
};

const useHostEvents = (props: ExtensionWebviewFrameProps) => {
  const [fallback] = useState(createHostEventPublisher);
  if (!props.workbench || !props.placement) return fallback;
  return getBridgeWebviewHostEventPublisher(props.workbench, props.placement, {
    projectId: props.projectId,
    renderedViewId: props.webviewId,
    statusBar: props.statusWidget,
  });
};

const ActiveExtensionWebviewFrame = (props: ExtensionWebviewFrameProps) => {
  const owner = getRuntimeCollections();
  const queryScope = useDashboardQueryScope();
  const visibility = useWebviewVisibility(props.visible);
  const { extensionId, extensionInstanceId, installName, projectId, resource, title, webview, webviewId } = props;
  const { themePreference, themePreferences } = useThemePreference();
  const projectExtensions = useProjectExtensions(projectId, "webview");
  const { showError, showNotice, feedback, clearError, requireReload, surfaceRef } = useWebviewFeedback(
    props,
    projectExtensions.data?.extensions,
  );
  const executeCommand = useExecuteExtensionCommand(
    projectId,
    (notice) => (notice.type === "error" ? showError(notice) : showNotice({ ...notice, type: notice.type })),
    requireReload,
  );
  const hostEvents = useHostEvents(props);
  const liveResource = useResourceLive(hostEvents, projectId, extensionId, resource ?? props.placement?.resource);
  const { pageLocation, pageParams } = useWebviewPageProps(props.workbench, props.placement);
  const [lastCommand, setLastCommand] = useState<ExtensionCommandEvent | null>(null);
  const locale = useWebviewLocale();
  const paused = usePausedExtensions();
  const installedExtensionId = webview?.runtimeUrl
    ? parseExtensionWebviewPath(webview.runtimeUrl)?.scope.installedExtensionId
    : undefined;
  useEffect(() => subscribeToExtensionCommandFeed((event) => setLastCommand(event)), []);

  if (!webview) return null;

  const colorScheme = getThemePreferenceMode(themePreference, themePreferences);
  const frameTitle = webview.title
    ? resolveLocalizableString(webview.title, extensionId, undefined, owner, projectId)
    : (title ?? "Extension view");
  const translations = getExtensionTranslationContext(extensionId, locale, owner, projectId);
  const declarations = () => getCachedDashboardExtensionMetadata(projectId, owner);
  const isBackgroundRead = (commandId: string) => isWorkbenchWebviewReadCommand(commandId, declarations());
  const commandQueries = projectId
    ? createDashboardWebviewCommandQueries({
        runtime: owner,
        isBackgroundRead,
        queryScope,
        projectId,
        extensionId,
        extensionInstanceId,
        webviewId,
        source: [installedExtensionId, webview.runtimeUrl, webview.moduleUrl],
        slotKind: props.slotKind,
        resource: resource ?? props.placement?.resource,
        workbench: props.workbench,
        placement: props.placement,
        frameVisibility: visibility,
        events: hostEvents,
      })
    : undefined;

  const serviceQueries = createDashboardWebviewServiceQueries({
    workbench: props.workbench,
    runtime: owner,
    projectId,
    queryScope,
    extensionId,
    source: [extensionInstanceId, installedExtensionId, webview.runtimeUrl, webview.moduleUrl],
    events: hostEvents,
    performance: props.workbench ? getPerformanceDiagnosticsAdapter(props.workbench.settings) : undefined,
  });

  const adapters = createDashboardExtensionWebviewAdapters({
    base: {
      commandQueries,
      accountQueries: serviceQueries.account,
      performanceQueries: serviceQueries.performance,
      hostEvents,
      ...createFrameCommandAdapters({
        workbench: props.workbench,
        projectId,
        placement: props.placement?.placementIdentity,
        resource: resource ?? props.placement?.resource,
        slot: webviewCommandSlot({ projectId, webviewId, slotKind: props.slotKind }),
        declarations,
        captureFrameVisibility: visibility.capture,
        clearError,
        execute: ({ commandId, ...body }, signal, canPresent) =>
          executeCommand.mutateAsync({ signal, commandId, body: { ...body, source: "dashboard" }, canPresent }),
      }),
      liveResource,
      streamCommand: projectId
        ? (input, signal) => {
            const { commandId, ...body } = input;
            return getApiClient().extensions.stream(commandId, { ...body, projectId, source: "dashboard" }, { signal });
          }
        : undefined,
      commandCompleted: (response) => publishExtensionCommandEvent(response, { projectId }, owner),
      settings: createDashboardWebviewSettingsAdapter(
        owner,
        props,
        installedExtensionId,
        serviceQueries.requireCurrent,
      ),
      notifications: createDashboardWebviewNotices({
        showError,
        showNotice,
      }),
    },
    queryAuthority: { id: JSON.stringify(queryScope), assertCurrent: serviceQueries.requireCurrent },
    extensionId,
    extensionInstanceId,
    projectId,
    webviewId,
    workbench: props.workbench,
    placement: props.placement,
    textTarget: props.textTarget,
    frameVisibility: visibility,
    isBackgroundRead,
    ownedPreferences: createDashboardOwnedPreferences({
      runtime: owner,
      projectId,
      instanceId: extensionInstanceId,
      installName,
    }),
  });
  const capabilities = createExtensionWebviewHostCapabilities(adapters);

  if (!webview.runtimeUrl || !webview.moduleUrl) {
    if (!webview.assetUrl) {
      return (
        <Center px="md" color="fg.muted">
          <Text textStyle="paragraph/S/regular">Extension view is still building...</Text>
        </Center>
      );
    }

    return <StaticWebviewSurface key={webviewId} colorScheme={colorScheme} title={frameTitle} webview={webview} />;
  }

  // A paused extension's frames unmount, so Chromium ends its renderer process.
  if (installedExtensionId && paused.has(installedExtensionId)) {
    const extensionName =
      projectExtensions.data?.extensions.find((extension) => extension.installedExtensionId === installedExtensionId)
        ?.displayName ?? frameTitle;
    return <PausedExtensionView installedExtensionId={installedExtensionId} name={extensionName} />;
  }

  const view = {
    id: webviewId,
    extensionId,
    label: frameTitle,
    webview: {
      moduleUrl: buildAbsoluteApiUrl(webview.moduleUrl),
      capabilities: webview.capabilities,
      styles: (webview.styles ?? []).map((styleUrl) => buildAbsoluteApiUrl(styleUrl)),
      runtimeUrl: buildAbsoluteApiUrl(webview.runtimeUrl),
    },
  };

  return (
    <>
      <BridgedWebviewSurface
        surfaceRef={surfaceRef}
        key={JSON.stringify([view.id, view.webview.runtimeUrl, view.webview.moduleUrl])}
        visible={props.visible}
        workbench={props.workbench}
        sizing={props.sizing}
        statusWidget={props.statusWidget}
        loading={props.loading}
        view={view}
        extensionProps={{
          projectId,
          queryScope,
          ...authorizedWebviewQuerySeeds({
            declared: webview.capabilities,
            capabilities,
            commands: commandQueries?.seeds,
            account: serviceQueries.account.seeds,
            performance: serviceQueries.performance?.seeds,
            preferences: adapters.preferenceQueries?.seeds,
          }),
          presentation: props.workbench?.layout
            .getLayout()
            .regions.overlay.widgets.some((item) => item.widgetId === props.placement?.instanceId)
            ? "dialog"
            : undefined,
          themePreference,
          locale,
          lastCommand,
          resource,
          pageLocation,
          statusBarContext: props.statusBarContext,
          viewLocation: {
            section: props.placement?.section,
            position: props.placement?.position,
            pageContext: props.placement?.pageContext,
          },
          pageParams,
          translations,
        }}
        theme={colorScheme}
        capabilities={capabilities}
        hostEvents={hostEvents}
      />
      {feedback}
    </>
  );
};
