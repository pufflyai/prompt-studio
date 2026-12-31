import { Box, Flex, Tabs } from "@chakra-ui/react";
import { Header, ScrollArea } from "@pstdio/ui";
import { sizesToContentHeight } from "pst-extensions/bridge/contract";
import { type ReactNode, useState } from "react";
import { getWorkbenchRenderers, type WorkbenchPanelRenderInput, type WorkbenchRendererRegistration } from "../../model";
import { isPageContent } from "../../model/registries/pages/page-content";
import { pageResourceContextKey } from "../../model/registries/pages/page-resource-context";
import { ControlSlot } from "../../shell/header/control-slot";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";

export type RenderChildView = (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;

interface Props {
  input: WorkbenchPanelRenderInput;
  viewId: string;
  renderChild: RenderChildView;
}

/** A panel beside the sections can have the same id as one of them. */
const sectionInstanceId = (instance: WorkbenchPanelRenderInput["instance"], id: string) =>
  `${instance.instanceId}:tab:${id}`;

/** The page's URL names its section, and a panel saves it with its place. Any other view keeps the section it last showed. */
const useSelectedTab = ({ workbench, instance }: WorkbenchPanelRenderInput, initial: string | undefined) => {
  const [kept, setKept] = useState<string>();
  const ownsPage = !instance.viewPanelPath?.length;
  const routed = useWorkbenchStore(workbench.pages.store, (state) => {
    const page = state.pages[state.activePageId ?? ""];
    return (
      ownsPage &&
      isPageContent(page, instance.placementIdentity) &&
      // Pages of other resources and documents stay mounted behind the open one.
      pageResourceContextKey(page, state.location?.resource) === pageResourceContextKey(page, instance.resource)
    );
  });
  const routedTab = useWorkbenchStore(workbench.pages.store, (state) => state.location?.tab);
  const panel = ownsPage && instance.placementIdentity?.kind !== "page" ? instance.placementIdentity : undefined;
  const local = panel ? instance.viewTab : kept;
  const selected = routed ? routedTab : local;
  // Another page's location says nothing about this view, so remember the section before this page is left.
  if (selected !== kept) setKept(selected);
  const select = (value: string) => {
    const tab = value === initial ? undefined : value;
    if (routed) return workbench.pageLocations.selectTab(tab);
    if (panel?.kind === "mode") return workbench.modePlacements.updatePlacement(panel, { viewTab: tab });
    if (panel?.kind === "shell") return workbench.shellPlacements.updatePlacement(panel, { viewTab: tab });
    setKept(tab);
  };
  return [selected, select] as const;
};

/** Fixed sections of one view, with its actions and those of the open section beside them. Each loads when it is first opened, and keeps its state while another one shows. */
const ViewTabSections = ({ input, viewId, renderChild }: Props) => {
  const { workbench, instance, visible } = input;
  const body = useWorkbenchStore(workbench.views.store, (state) => state.views[viewId]?.body);
  const sections = body?.kind === "tabs" ? body : undefined;
  const initial = sections?.tabs.find(({ id }) => id === sections.default) ?? sections?.tabs[0];
  const [selected, select] = useSelectedTab(input, initial?.id);
  const [opened, setOpened] = useState<readonly string[]>([]);
  if (!sections) return null;
  const { tabs } = sections;
  const active = tabs.find(({ id }) => id === selected) ?? initial;
  if (!active) return null;
  if (!opened.includes(active.id)) setOpened([...opened, active.id]);
  const file =
    instance.resource?.type === "workspace" &&
    Boolean(getWorkbenchRenderers(workbench).getFileRenderer(active.viewId)?.documentKey);
  const contentSized = sizesToContentHeight(input.sizing);
  return (
    <Tabs.Root
      value={active.id}
      onValueChange={({ value }) => select(value)}
      size="sm"
      variant="outline"
      display="flex"
      flexDirection="column"
      h={contentSized ? "auto" : "full"}
      minH="0"
      data-view-tabs={viewId}
    >
      <Header
        as="div"
        variant="main"
        flexShrink="0"
        minW="0"
        gap="xs"
        overflow="hidden"
        // The selected tab covers this line, which a border of the row would not allow.
        boxShadow="inset 0 -1px {colors.border.subtle}"
      >
        <ScrollArea
          height="full"
          flex={file ? "0 0 max-content" : "1"}
          maxW={file ? "40%" : undefined}
          minW="0"
          size="xs"
          showVerticalScrollbar={false}
          showHorizontalScrollbar
          contentProps={{ h: "full" }}
        >
          <Tabs.List h="full">
            {tabs.map((tab) => (
              <Tabs.Trigger key={tab.id} value={tab.id} flexShrink="0">
                {tab.icon && <WorkbenchIcon name={tab.icon} size={14} />}
                {tab.title}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </ScrollArea>
        {tabs.map(({ id }) => (
          <ControlSlot
            key={id}
            name={`view-actions:${sectionInstanceId(instance, id)}`}
            flex={file && id === active.id ? "1" : "0 0 auto"}
            hidden={id !== active.id}
          />
        ))}
        <ControlSlot name={`view-actions:${instance.instanceId}`} flexShrink="0" />
      </Header>
      {tabs.map((tab) => {
        const shown = tab.id === active.id;
        const binding = getWorkbenchRenderers(workbench).getRenderer(tab.viewId);
        return (
          <Tabs.Content key={tab.id} value={tab.id} asChild>
            <Flex direction="column" flex={contentSized ? "0 0 auto" : "1"} minH="0" minW="0" p="0">
              {binding && (shown || opened.includes(tab.id)) && (
                <Box
                  flex="1"
                  minH="0"
                  minW="0"
                  // The smoke check of an extension reads which views loaded.
                  data-workbench-view={tab.viewId}
                  data-workbench-renderer="mounted"
                >
                  {renderChild(binding, {
                    ...input,
                    visible: visible !== false && shown,
                    viewId: tab.viewId,
                    statusBar: false,
                    instance: {
                      ...instance,
                      instanceId: sectionInstanceId(instance, tab.id),
                      panelId: tab.viewId,
                      viewId: tab.viewId,
                      // Reads and saved state belong to a placement and this path.
                      viewPanelPath: [...(instance.viewPanelPath ?? []), `tab:${tab.id}`],
                      menuOwnerWidgetId: instance.menuOwnerWidgetId ?? instance.instanceId,
                      tab: undefined,
                    },
                    panel: { ...input.panel, id: tab.viewId, rendererId: tab.viewId },
                  })}
                </Box>
              )}
            </Flex>
          </Tabs.Content>
        );
      })}
    </Tabs.Root>
  );
};

/** Another resource or document starts with the section its link names, and loads the others again unless the page reuses its view. */
export const ViewTabs = (props: Props) => {
  const { workbench, instance } = props.input;
  const { resource, placementIdentity: owner } = instance;
  const page = useWorkbenchStore(workbench.pages.store, ({ pages }) =>
    owner?.kind === "page" ? pages[owner.pageId] : undefined,
  );
  const reused = page?.reuseViewForResources;
  return <ViewTabSections key={resource && !reused ? pageResourceContextKey(page, resource) : ""} {...props} />;
};
