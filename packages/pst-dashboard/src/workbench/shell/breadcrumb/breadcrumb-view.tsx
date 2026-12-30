import { HStack, Text } from "@chakra-ui/react";
import { Breadcrumb, type ResourceContextAction, Tooltip } from "@pstdio/ui";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { WorkbenchBreadcrumbItem, WorkbenchCore } from "../../model";
import { resolveResourcePreview } from "../../model/registries/resources/resource-preview";
import { useWorkbenchReadNotice } from "../../renderers/use-workbench-read-notice";
import { useWorkbenchResourceActionResolver } from "../menus/resource-actions";
import { createWorkbenchResourceMenu, createWorkbenchViewMenu } from "../menus/resource-menu";
import { PageDrag } from "../region/panel-position-controls";
import { WorkbenchIcon } from "../shared/icon";
import { placementMenuActions } from "../shared/placement-menu-actions";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext } from "../shared/view-activity-context";
import { breadcrumbSnapshot } from "./breadcrumb-snapshot";
import { useBreadcrumbPlacement } from "./use-breadcrumb-placement";

interface WorkbenchBreadcrumbViewProps {
  workbench: WorkbenchCore;
}
const WorkbenchBreadcrumbIcon = (props: { item: WorkbenchBreadcrumbItem }) => {
  const { item } = props;
  const resource = item.icon === item.resource?.icon ? item.resource : undefined;
  return (
    <WorkbenchIcon
      name={item.icon}
      size={14}
      flexShrink={0}
      color={resource?.iconColor ?? "fg.muted"}
      role={resource?.iconLabel ? "img" : undefined}
      aria-label={resource?.iconLabel}
      aria-hidden={resource?.iconLabel ? undefined : true}
    />
  );
};
const WorkbenchBreadcrumbTitle = (props: { item: WorkbenchBreadcrumbItem; draggable?: boolean }) => {
  const { item, draggable } = props;
  const page = useContext(PageDrag);
  const drag = draggable ? page : undefined;
  const cursor = drag?.listeners ? "grab" : "auto";
  const title = item.title as ReactNode;
  const labelRef = useRef<HTMLSpanElement>(null);
  const [clippedByTrail, setClippedByTrail] = useState(false);

  useEffect(() => {
    // Observe the icon-and-label row: the label's optical offset lets its overflow-hidden ancestors crop it
    // vertically, so the label alone never becomes fully visible and its observer would never update.
    const row = labelRef.current?.parentElement;
    const trail = row?.closest("nav");
    if (!row || !trail) return;

    // The trail can crop an ancestor label that still fits inside its own element.
    const observer = new IntersectionObserver(
      ([entry]) => {
        setClippedByTrail(entry.intersectionRect.width < entry.boundingClientRect.width);
      },
      { root: trail, threshold: [0, 1] },
    );
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  return (
    <Tooltip content={title} overflowRef={clippedByTrail ? undefined : labelRef} positioning={{ placement: "bottom" }}>
      <HStack
        as="span"
        alignItems="center"
        gap="2xs"
        minW="0"
        ref={drag?.setNodeRef}
        data-workbench-page-drag-handle={draggable || undefined}
        onMouseDown={(event) => drag?.listeners?.onMouseDown?.(event)}
        onTouchStart={(event) => drag?.listeners?.onTouchStart?.(event)}
        css={{ WebkitAppRegion: "no-drag" }}
        userSelect={drag?.listeners ? "none" : undefined}
        cursor={drag?.isDragging ? "grabbing" : cursor}
      >
        <WorkbenchBreadcrumbIcon item={item} />
        <Text asChild layerStyle="navigationLabel" minW="0" maxW="15rem" lineHeight="1.25rem" truncate>
          <span ref={labelRef}>{title}</span>
        </Text>
      </HStack>
    </Tooltip>
  );
};
export const buildWorkbenchBreadcrumbItems = (
  items: WorkbenchBreadcrumbItem[] | undefined,
  actionsForResource?: (item: WorkbenchBreadcrumbItem) => ResourceContextAction[] | undefined,
) =>
  (items ?? []).map((item, index) => {
    const actions = actionsForResource?.(item);
    return {
      title: <WorkbenchBreadcrumbTitle item={item} draggable={index === items!.length - 1} />,
      url: item.url,
      onClick: item.onClick,
      ...(actions?.length ? { contextMenuActions: actions } : {}),
    };
  });
export const WorkbenchBreadcrumbView = (props: WorkbenchBreadcrumbViewProps) => {
  const { workbench } = props;
  const active = useContext(ViewActivityContext);
  const changes = useWorkbenchStore(workbench.resources.preview.store, (state) => state.changes);
  const items = useWorkbenchStore(workbench.breadcrumbs.store, (state) => state.items) ?? [];
  const { content, snapshot, resourcePresentation } = useBreadcrumbPlacement(workbench);
  useWorkbenchReadNotice(workbench, "page controls", {
    visible: active,
    scope: JSON.stringify([content?.placementIdentity, content?.resource?.id]),
    failed: snapshot.loadState === "failed",
    waiting: snapshot.loadState === "pending",
  });
  useWorkbenchResourceActionResolver(workbench);
  if (items.length === 0) return null;
  const resource = content?.resource;
  const crumbs = items.flatMap<WorkbenchBreadcrumbItem>((item) => {
    if (!item.resource) return [item];
    const projected = resolveResourcePreview(item.resource, changes);
    if (!projected) return [];
    const current = breadcrumbSnapshot(
      item,
      items.at(-1),
      resource,
      resourcePresentation,
      workbench.pages.resourceReferenceKey,
    );
    return [
      {
        ...item,
        resource: projected,
        title: projected !== item.resource ? projected.label : (current.label ?? item.title),
        icon: projected.icon === item.resource.icon ? item.icon : projected.icon,
      },
    ];
  });
  if (content && !resource && crumbs.length && snapshot.label && snapshot.label !== crumbs.at(-1)?.title) {
    crumbs.push({ title: snapshot.label, icon: snapshot.icon ?? crumbs.at(-1)?.icon });
  }
  if (
    resource &&
    resolveResourcePreview(resource, changes) &&
    !crumbs.some(
      (item) =>
        item.resource &&
        workbench.pages.resourceReferenceKey(item.resource) === workbench.pages.resourceReferenceKey(resource),
    )
  ) {
    crumbs.push({
      title: resourcePresentation.label ?? resource.label ?? resource.id,
      icon:
        resource.icon ??
        resourcePresentation.icon ??
        workbench.resources.getKind(resource.type, resource.extensionId)?.icon,
      resource,
    });
  }
  return (
    <Breadcrumb
      data-workbench-breadcrumb=""
      onDragStartCapture={(event) => {
        const target = event.target as Element;
        const handle = "[data-workbench-page-drag-handle]";
        if (target.closest(handle) || target.querySelector(handle)) event.preventDefault();
      }}
      items={buildWorkbenchBreadcrumbItems(crumbs, (item) => [
        ...(item.resource || item === crumbs.at(-1)
          ? createWorkbenchResourceMenu(
              workbench,
              item.resource,
              !resource && item === crumbs.at(-1)
                ? snapshot
                : breadcrumbSnapshot(item, crumbs.at(-1), resource, snapshot, workbench.pages.resourceReferenceKey),
              item === crumbs.at(-1) ? content : undefined,
            )
          : []),
        ...(item === crumbs.at(-1) ? createWorkbenchViewMenu(workbench, content) : []),
        ...placementMenuActions(
          workbench,
          { menu: item.menu },
          item.resource,
          item === crumbs.at(-1) ? content : undefined,
        ),
      ])}
      separator="/"
      separatorGap="xs"
      display="flex"
      h="full"
    />
  );
};
