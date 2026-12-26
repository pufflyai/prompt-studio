import { Box, Center, Flex, Text } from "@chakra-ui/react";
import type { TerminalViewBinding } from "@pstdio/sdk/api";
import { useThemePreference, ViewLayout } from "@pstdio/ui";
import { createTerminalThemeFromPreference, Terminal, type TerminalBridge } from "@pstdio/ui/terminal";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ResourceRef, WorkbenchCore, WorkbenchPanelInstance, WorkbenchTerminalController } from "../../model";
import { resolveInstanceWidgetId } from "../../model/registries/layout/layout-operations";
import { useWorkbenchStore } from "../shared/use-workbench-store";

interface ControllerTerminalBridgeOptions {
  getOwnerId?: () => string | undefined;
  getViewBinding?: () => TerminalViewBinding | undefined;
  getBindingId?: () => string | undefined;
  getResource?: () => ResourceRef | undefined;
  getTitle?: () => string | undefined;
}

const workspacePathFromResource = (resource: ResourceRef | undefined) => {
  const workspacePath = resource?.metadata?.workspacePath;
  return typeof workspacePath === "string" && workspacePath.length > 0 ? workspacePath : undefined;
};

const withTerminalRequestDefaults = (
  request: Parameters<TerminalBridge["openSession"]>[0],
  resource: ResourceRef | undefined,
) => {
  const cwd = workspacePathFromResource(resource);
  return cwd && !request.cwd ? { ...request, cwd } : request;
};

// Adapts the core terminal controller to the renderer-side `TerminalBridge`
// contract. Sessions opened by the panel land in the same controller registry
// the `terminal.session` webview capability uses, so host UI and extension
// webviews always see one session registry.
export const createControllerTerminalBridge = (
  terminal: WorkbenchTerminalController,
  options: ControllerTerminalBridgeOptions = {},
): TerminalBridge => ({
  async openSession(request) {
    const view = options.getViewBinding?.();
    const { sessionId } = await terminal.open({
      ownerId: options.getOwnerId?.(),
      view,
      bindingId: options.getBindingId?.(),
      request: view ? request : withTerminalRequestDefaults(request, options.getResource?.()),
      title: options.getTitle?.(),
    });
    return {
      id: sessionId,
      write: (data) => terminal.write({ sessionId, data }),
      resize: (cols, rows) => terminal.resize({ sessionId, cols, rows }),
      kill: (signal) => terminal.kill({ sessionId, signal }),
      onData: (handler) => terminal.subscribe(sessionId, { onData: handler }),
      onExit: (handler) => terminal.subscribe(sessionId, { onExit: handler }),
      onError: (handler) => terminal.subscribe(sessionId, { onError: handler }),
    };
  },
});

export interface NativeTerminalViewOwner {
  ownerId: string;
  projectId: string;
  viewId: string;
  isCurrent(): boolean;
  /** Stop the terminal of a view's Panel when the tab that shows the view closes. */
  watchPanel(workbench: WorkbenchCore, panel: { instanceId: string; menuOwnerWidgetId: string }): void;
}

interface WorkbenchTerminalPanelProps {
  nativeView?: NativeTerminalViewOwner;
  placement: WorkbenchPanelInstance;
  workbench: WorkbenchCore;
}

/**
 * Body of the host-owned terminal panel. Chrome (tab, title, close action,
 * resize) comes from the workbench `secondary` region; this component only mounts
 * the terminal bound to the workbench terminal controller. Collapsing the panel
 * keeps the terminal mounted. Scope changes keep the session alive; the terminal
 * module ends it when its tab is explicitly closed.
 */
export const WorkbenchTerminalPanel = (props: WorkbenchTerminalPanelProps) => {
  const { placement, workbench, nativeView } = props;
  const { themePreference, themePreferences } = useThemePreference();
  const preference = themePreferences.find((theme) => theme.id === themePreference)!;
  const placementRef = useRef(placement);
  // A layout effect runs before the terminal's passive effect opens a session,
  // so a session opened in the same commit reads the current placement.
  useLayoutEffect(() => {
    placementRef.current = placement;
  }, [placement]);
  const [bridge] = useState(() =>
    createControllerTerminalBridge(workbench.terminal, {
      getBindingId: () => placementRef.current.instanceId,
      getOwnerId: () => nativeView?.ownerId,
      getViewBinding: () => {
        if (!nativeView) return;
        if (!nativeView.isCurrent()) throw new Error("Native terminal owner was disposed");
        const resource = placementRef.current.resource;
        if (resource?.projectId && resource.projectId !== nativeView.projectId)
          throw new Error("Native terminal resource belongs to another project");
        return { projectId: nativeView.projectId, viewId: nativeView.viewId, resource };
      },
      getResource: () => placementRef.current.resource,
      getTitle: () => placementRef.current.title,
    }),
  );
  const [sessionId, setSessionId] = useState<string>();
  // The terminal resource label follows the session's foreground process name.
  const processTitle = useWorkbenchStore(workbench.terminal.store, (state) =>
    sessionId ? state.sessionsById[sessionId]?.title : undefined,
  );
  const keyboardActive = useWorkbenchStore(workbench.keyboard.store, (state) => state.active);
  const active = useWorkbenchStore(workbench.layout.store, (state) => {
    const widgetId = resolveInstanceWidgetId(state.layout, placement);
    const region = Object.values(state.layout.regions).find((region) =>
      region.widgets.some((candidate) => candidate.widgetId === widgetId),
    );
    if (!region) return false;
    return (region.activeWidgetId ?? region.widgets[0]?.widgetId) === widgetId;
  });
  const updateShellPlacement = workbench.shellPlacements.updatePlacement;

  const { instanceId, menuOwnerWidgetId } = placement;
  useEffect(() => {
    if (menuOwnerWidgetId) nativeView?.watchPanel(workbench, { instanceId, menuOwnerWidgetId });
  }, [nativeView, workbench, instanceId, menuOwnerWidgetId]);

  useEffect(() => {
    if (!sessionId || !processTitle) return;
    const currentPlacement = workbench.layout.getLayout().regions;
    const current = Object.values(currentPlacement)
      .flatMap((region) => region.widgets)
      .find((candidate) => candidate.widgetId === placement.instanceId);
    const identity = current?.placementIdentity;
    if (identity?.kind === "shell" && current?.resource) {
      updateShellPlacement(identity, { resource: { ...current.resource, label: processTitle } });
    }
  }, [sessionId, processTitle, placement.instanceId, workbench.layout, updateShellPlacement]);

  const available = workbench.terminal.isAvailable();
  return (
    // A grouped layout resolves its height against this flex column.
    <Flex direction="column" h="full" w="full" minH="0" minW="0">
      <ViewLayout
        name="terminal"
        parts={{
          unavailable: available ? null : (
            <Center h="full" w="full" px="md">
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                Terminal sessions are not available in this workbench host.
              </Text>
            </Center>
          ),
          session: available ? (
            <Box h="full" minH="0" minW="0" w="full">
              <Terminal
                bridge={bridge}
                theme={createTerminalThemeFromPreference(preference)}
                autoFocus={active && !keyboardActive}
                killOnUnmount={false}
                onSessionOpen={setSessionId}
              />
            </Box>
          ) : null,
        }}
      />
    </Flex>
  );
};
