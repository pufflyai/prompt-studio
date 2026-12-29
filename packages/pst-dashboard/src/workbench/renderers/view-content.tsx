import { resourceKey } from "@pstdio/sdk/extensions";
import { SettingsContentSkeleton, ViewComposition } from "@pstdio/ui";
import { KanbanRendererSkeleton } from "@pstdio/ui/kanban-skeleton";
import { createContext, type ReactNode, Suspense, useContext, useEffect, useLayoutEffect } from "react";
import {
  getWorkbenchRenderers,
  rendererReadKey,
  type WorkbenchCore,
  type WorkbenchPanelRenderInput,
  type WorkbenchRendererRegistration,
} from "../model";
import { getWorkbenchQueries } from "../model/workbench-queries";
import type { CommandParamFieldRenderer } from "../shell/command-palette/command-params-dialog";
import type { SidenavContextActionsChange } from "../shell/shared/sidenav-context-actions";
import { preloadDataTable, WorkbenchDataTableView } from "./data-table/lazy-data-table-view";
import { getFileContentCache } from "./file/file-renderer-load-state";
import { WorkbenchFileRendererView } from "./file/file-renderer-view";
import { createLazyPanel } from "./lazy-panel";
import { RichView } from "./rich-view";
import { type RenderChildView, ViewTabs } from "./tabs/view-tabs";
import { WorkbenchTreeView } from "./tree/tree-view";

const WorkbenchControlsView = createLazyPanel(async () => ({
  default: (await import("./controls/controls-view")).WorkbenchControlsView,
}));
const Board = createLazyPanel(async () => ({
  default: (await import("./kanban/kanban-view")).WorkbenchKanbanView,
}));
const ResourceList = createLazyPanel(async () => ({
  default: (await import("./resource-list/resource-list-view")).WorkbenchResourceListView,
}));

interface ViewOptions {
  renderParamField?: CommandParamFieldRenderer;
  onSidenavContextActionsChange?: SidenavContextActionsChange;
}
const ViewContext = createContext<ViewOptions>({});

// Each mounted workbench owns its adapters. Detached tabs can share a core
// without a render in one window changing the callbacks in another window.
export const ViewEnvironment = (props: ViewOptions & { workbench: WorkbenchCore; children: ReactNode }) => {
  const { workbench, renderParamField, onSidenavContextActionsChange, children } = props;
  useLayoutEffect(() => {
    const subscription = workbench.resources.onWillRemove((resource) => {
      getFileContentCache(getWorkbenchQueries(workbench)).clearResource(resourceKey(resource));
      return [];
    });
    return () => subscription.dispose();
  }, [workbench]);
  // Startup leaves out the built-in views' code. Load it once the app is idle, so their first page opens at once.
  useEffect(() => {
    const preload = () => {
      for (const load of [Board.preload, ResourceList.preload, WorkbenchControlsView.preload, preloadDataTable])
        void load();
    };
    const timer = setTimeout(preload, 500);
    return () => clearTimeout(timer);
  }, []);
  return <ViewContext value={{ renderParamField, onSidenavContextActionsChange }}>{children}</ViewContext>;
};

interface ViewProps {
  binding: WorkbenchRendererRegistration;
  input: WorkbenchPanelRenderInput;
}

const treeContextId = ({ workbench, instance }: WorkbenchPanelRenderInput) => {
  const config = workbench.layout.getPanel(instance.panelId)?.config;
  if (config && typeof config === "object" && "viewContextId" in config && typeof config.viewContextId === "string")
    return config.viewContextId;
  return instance.viewId;
};

/** Resolve existing view declarations at the React boundary. Data stores never import the components. */
export const BoundView = (props: ViewProps & ViewOptions) => {
  const { binding, input, renderParamField, onSidenavContextActionsChange } = props;
  if (binding.render) return binding.render(input) as ReactNode;
  const { workbench, panel, instance, visible } = input;
  const sources = getWorkbenchRenderers(workbench);
  const common = { workbench, placement: instance, visible, renderParamField };
  switch (binding.component) {
    case "tree":
      return (
        <WorkbenchTreeView
          {...common}
          statusBar={input.statusBar}
          treeViewId={binding.id}
          readOwnerKey={rendererReadKey(instance)}
          resource={instance.resource}
          viewId={treeContextId(input)}
          onSidenavContextActionsChange={panel.region === "sidenav" ? onSidenavContextActionsChange : undefined}
        />
      );
    case "file": {
      const contribution = sources.getFileRenderer(binding.id);
      return contribution ? (
        <WorkbenchFileRendererView
          workbench={workbench}
          placement={instance}
          contribution={contribution}
          presentationInput={input}
        />
      ) : null;
    }
    case "controls": {
      const contribution = sources.getControlsRenderer(binding.id);
      return contribution ? (
        <Suspense fallback={<SettingsContentSkeleton />}>
          <WorkbenchControlsView {...common} contribution={contribution} />
        </Suspense>
      ) : null;
    }
    case "dataTable": {
      const contribution = sources.getDataTableRenderer(binding.id);
      return contribution ? <WorkbenchDataTableView {...common} contribution={contribution} /> : null;
    }
    case "kanban":
    case "resourceList": {
      const contribution = sources.getKanbanRenderer(binding.id);
      if (!contribution) return null;
      const isList = binding.component === "resourceList";
      const Collection = isList ? ResourceList : Board;
      const viewMode = isList ? "list" : (contribution.defaultSettings?.viewMode ?? "board");
      return (
        <Suspense fallback={<KanbanRendererSkeleton viewMode={viewMode} />}>
          <Collection {...common} contribution={contribution} />
        </Suspense>
      );
    }
  }
};

export const ViewContent = (props: ViewProps & { parents?: readonly string[] }): ReactNode => {
  const options = useContext(ViewContext);
  const parents = props.parents ?? [];
  const renderChild: RenderChildView = (binding, input) => (
    <ViewContent binding={binding} input={input} parents={[...parents, props.binding.id]} />
  );
  const renderBody = (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => (
    <ViewComposition value={input.workbench.views.getView(binding.id)?.presentation}>
      {binding.component === "tabs" ? (
        <ViewTabs input={input} viewId={binding.id} renderChild={renderChild} />
      ) : (
        <BoundView binding={binding} input={input} {...options} />
      )}
    </ViewComposition>
  );
  if (parents.includes(props.binding.id)) return null;
  const { instance, panel } = props.input;
  // Another view's header and a status bar item have room for the body only.
  if ((instance.viewId && instance.viewId !== props.binding.id) || panel.region === "status")
    return renderBody(props.binding, props.input);
  return (
    <RichView input={props.input} viewId={props.binding.id} parents={parents} renderChild={renderChild}>
      {renderBody(props.binding, props.input)}
    </RichView>
  );
};
