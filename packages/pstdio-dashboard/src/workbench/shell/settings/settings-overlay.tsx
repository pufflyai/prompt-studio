import { Box, Flex, Text } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import { ResizableSplitLayout, SettingsNavigationSkeleton } from "@pstdio/ui";
import { useLayoutEffect } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import {
  getWorkbenchRenderers,
  type PreferenceScope,
  type SettingsRegistry,
  type WorkbenchPanelRenderInput,
} from "../../model";
import { WorkbenchTreeView } from "../../renderers/tree/tree-view";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { SettingsLeaveWarning } from "./settings-leave-warning";
import type { SettingsHostFields } from "./settings-page-context";
import { SettingsSurfacePanel } from "./settings-surface-panel";
import { useSettingsRevision } from "./use-settings-revision";
export interface SettingsOverlayProps extends SettingsHostFields {
  input: WorkbenchPanelRenderInput;
  settings: SettingsRegistry;
  navTreeId: string;
  title?: string;
  resolveScopeId?: (scope: PreferenceScope) => string | undefined;
}
// The settings surface rendered inside the overlay dialog: a titled header bar,
// then a full-height resizable nav on the left and the dispatching panel on the
// right. Nav clicks execute the settings command, which re-opens this singleton
// overlay with the new resource — selection stays resource-driven and the dialog
// never closes mid-navigation.
export const SettingsOverlay = (props: SettingsOverlayProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { input, settings, navTreeId, title, resolveScopeId } = props;
  useSettingsRevision(settings);
  // Extensions register after the navigation tree. Respect sections the user already collapsed.
  const sections = useWorkbenchStore(settings.store, (state) => state.sections);
  useLayoutEffect(() => {
    getWorkbenchRenderers(input.workbench).expandSections(
      navTreeId,
      Object.values(sections)
        .filter((s) => s.collapsible)
        .map((s) => s.id),
    );
  }, [input.workbench, navTreeId, sections]);
  const resource = input.instance.resource;
  const nav = (
    <Box h="full" minH="0" minW="0" w="full" bg="bg.subtle">
      <WorkbenchTreeView
        loadingContent={<SettingsNavigationSkeleton />}
        workbench={input.workbench}
        treeViewId={navTreeId}
        activeNodeId={resourceKey(resource)}
        visible={input.visible}
      />
    </Box>
  );
  const content = (
    <Box flex="1" h="full" minH="0" minW="0">
      <SettingsSurfacePanel
        credentialFields={props.credentialFields}
        key={resourceKey(resource)}
        input={input}
        settings={settings}
        resolveScopeId={resolveScopeId}
      />
    </Box>
  );
  return (
    <Flex direction="column" position="absolute" inset="0" minH="0" minW="0" overflow="hidden">
      <SettingsLeaveWarning workbench={input.workbench} />
      <Flex
        align="center"
        bg="bg.subtle"
        borderBottomWidth="1px"
        borderColor="border.subtle"
        flexShrink={0}
        gap="2"
        h="12"
        px="3.5"
        pr="12"
      >
        <Box color="fg.accent" display="inline-flex">
          <WorkbenchIcon name="settings" size={16} />
        </Box>
        <Text fontWeight="semibold" textStyle="sm">
          {title ?? translate("settings")}
        </Text>
      </Flex>
      <Box flex="1" minH="0" minW="0" position="relative" overflow="hidden">
        <ResizableSplitLayout
          position="absolute"
          inset="0"
          minH="0"
          minW="0"
          resizableSide="left"
          resizablePanel={nav}
          contentPanel={content}
          defaultSizePx={200}
          minSizePx={180}
          maxSizePx={280}
          contentMinSizePx={360}
          collapsible={false}
          resizeLabel={translate("resizeSettingsNavigation")}
          separator="line"
        />
      </Box>
    </Flex>
  );
};
