import { Box, Separator } from "@chakra-ui/react";
import { contributionRefId, type ResourceRef, resourceKey, type ViewRef } from "@pstdio/sdk/extensions";
import { ScrollArea } from "@pstdio/ui";
import { sizesToContentHeight } from "pst-extensions/bridge/contract";
import { Fragment, type ReactNode } from "react";
import {
  getWorkbenchRenderers,
  type RegisteredWorkbenchView,
  type WorkbenchPanelRenderInput,
  type WorkbenchRendererRegistration,
} from "../model";
import { viewPresentsResourceActivity } from "../shell/region/resource-activity-presentation";
import { WorkbenchResourceActivity } from "../shell/resource-activity/resource-activity";
import { useWorkbenchStore } from "../shell/shared/use-workbench-store";

/** The body's own height in the page. A form is as tall as its fields, and a document grows with its text. */
const FlowBody = ({ fills, grows, children }: { fills: boolean; grows: boolean; children: ReactNode }) => {
  if (!fills)
    return (
      <Box flex={grows ? "1 0 auto" : "0 0 auto"} minW="0">
        {children}
      </Box>
    );
  // The other bodies scroll by themselves, so they need a height of their own.
  return (
    <Box position="relative" flex="1 0 60cqh" minW="0">
      <Box position="absolute" inset="0">
        {children}
      </Box>
    </Box>
  );
};

interface Props {
  input: WorkbenchPanelRenderInput;
  view: RegisteredWorkbenchView | undefined;
  resource: ResourceRef | undefined;
  parents: readonly string[];
  renderChild: (binding: WorkbenchRendererRegistration, input: WorkbenchPanelRenderInput) => ReactNode;
  children: ReactNode;
}

const flowKinds = ["activity", "include"];

/** The view's body with Activity and included views where the view declares them. They scroll as one page. */
export const ViewFlow = ({ input, view, resource, parents, renderChild, children }: Props) => {
  const { workbench, instance, visible } = input;
  const binding = useWorkbenchStore(workbench.resources.store, () =>
    resource ? workbench.resources.getKind(resource.type, resource.extensionId)?.activity : undefined,
  );
  // An attached file shares its owner's resource, but the discussion belongs to the owner's own text.
  const showsActivity = useWorkbenchStore(workbench.pages.store, () =>
    viewPresentsResourceActivity(workbench, view, resource),
  );
  const content = view?.content;
  if (!view || !content?.children.some(({ kind }) => flowKinds.includes(kind))) return children;
  const included = content.children.some(({ kind }) => kind === "include");
  const contentSized = sizesToContentHeight(input.sizing);
  const fills = !contentSized && view.body.kind !== "file" && view.body.kind !== "controls";

  const includedView = (ref: ViewRef) => {
    const id = contributionRefId(ref, content.extensionId);
    const renderer = getWorkbenchRenderers(workbench).getRenderer(id);
    if (!renderer || parents.includes(id)) return null;
    return renderChild(renderer, {
      ...input,
      viewId: id,
      statusBar: false,
      sizing: "content-height",
      instance: {
        ...instance,
        instanceId: `${instance.instanceId}:${id}`,
        panelId: id,
        viewId: id,
        // Reads belong to a placement and this path, so views that share a page keep separate ones.
        viewPanelPath: [...(instance.viewPanelPath ?? []), id],
        // Navigation and open state follow the layout widget at any depth.
        menuOwnerWidgetId: parents.length ? instance.menuOwnerWidgetId : instance.instanceId,
        tab: undefined,
      },
      panel: { ...input.panel, id, rendererId: id },
    });
  };

  return (
    <ScrollArea
      h={contentSized ? "auto" : "full"}
      minH="0"
      data-view-flow=""
      viewportProps={fills ? { containerType: "size" } : undefined}
      contentProps={{ display: "flex", flexDirection: "column", minH: "full" }}
    >
      {content.children.map((child, index) => {
        if (child.kind === "body")
          return (
            <FlowBody key="body" fills={fills} grows={view.body.kind === "file" || !included}>
              {children}
            </FlowBody>
          );
        if (child.kind === "activity")
          return (
            resource &&
            binding &&
            showsActivity && (
              <WorkbenchResourceActivity
                key={resourceKey(resource)}
                workbench={workbench}
                binding={binding}
                resource={resource}
                ownerInstanceId={instance.instanceId}
                visible={visible !== false}
              />
            )
          );
        if (child.kind === "include")
          return (
            <Fragment key={index}>
              <Separator />
              <Box flex="0 0 auto" minW="0">
                {includedView(child.view)}
              </Box>
            </Fragment>
          );
        return null;
      })}
    </ScrollArea>
  );
};
