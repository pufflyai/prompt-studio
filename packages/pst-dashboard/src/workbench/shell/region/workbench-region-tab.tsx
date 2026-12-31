import { Box, CloseButton, Tabs, Text, useTabsContext } from "@chakra-ui/react";
import { PaletteShortcut, reorderMotion, Tooltip } from "@pstdio/ui";
import { type ReactElement, type RefObject, useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { closeWorkbenchTab } from "../../model/controllers/composition/reopen-tab";
import { runUserAction } from "../../model/shared/run-user-action";
import { placeShortcut } from "../keybindings/shortcut-placement";
import { ActivityDot } from "../resource-changes/activity-dot";
import { WorkbenchIcon } from "../shared/icon";
import { RegionTabMenu } from "./region-tab-menu";
import { resolveTabIconName } from "./region-tabs-visibility";
import { useRegionTab, type WorkbenchRegionTabProps } from "./use-region-tab";

const TabIcon = (props: { indicator?: import("../../model").WorkbenchTabSnapshot["indicator"]; icon?: string }) => {
  const { indicator, icon } = props;
  if (indicator)
    return (
      <WorkbenchIcon
        name={indicator.icon}
        size={12}
        flexShrink={0}
        color={indicator.color ?? "fg.muted"}
        role={indicator.label ? "img" : undefined}
        aria-label={indicator.label}
        aria-hidden={indicator.label ? undefined : true}
      />
    );
  return icon ? <WorkbenchIcon name={icon} size={12} flexShrink={0} color="fg.muted" /> : null;
};

// Shown before Close on active and inactive tabs; the tab's accessible description names it.
const UnsavedChangesDot = (props: { id: string; label: string }) => (
  <Box
    as="span"
    id={props.id}
    role="img"
    aria-label={props.label}
    data-tab-unsaved
    boxSize="1.5"
    bg="fg.warning"
    borderRadius="full"
    flexShrink="0"
  />
);

const RegionTabTooltip = (props: {
  label: string;
  detail?: string;
  shortcut?: string;
  labelRef: RefObject<HTMLSpanElement | null>;
  children: ReactElement;
}) => {
  const { label, detail, labelRef, children } = props;
  const content = detail ? (
    <>
      <Text>{label}</Text>
      <Text>{detail}</Text>
    </>
  ) : (
    label
  );
  return (
    <Tooltip
      ref={props.shortcut ? placeShortcut : undefined}
      open={props.shortcut ? true : undefined}
      content={
        props.shortcut ? (
          <span data-keyboard-tab-shortcut={label}>
            <PaletteShortcut binding={props.shortcut} />
          </span>
        ) : (
          content
        )
      }
      contentProps={{ pointerEvents: "none" }}
      overflowRef={detail || props.shortcut ? undefined : labelRef}
      closeDelay={150}
      positioning={{ placement: "bottom" }}
    >
      {children}
    </Tooltip>
  );
};

const tabIconName = ({ workbench, placement }: WorkbenchRegionTabProps, icon?: string) => {
  const widget = workbench.layout.getWidget(placement.contributionId);
  return (
    placement.resource?.icon ??
    icon ??
    resolveTabIconName(
      placement,
      widget,
      placement.resource
        ? workbench.resources.getKind(placement.resource.type, placement.resource.extensionId)?.icon
        : undefined,
    )
  );
};

const tabDescription = (labelId: string, activity: boolean, unsaved: boolean) => {
  return (
    [activity ? `${labelId}-activity` : undefined, unsaved ? `${labelId}-unsaved` : undefined]
      .filter(Boolean)
      .join(" ") || undefined
  );
};

const TabDropPreview = ({ edge }: { edge?: "before" | "after" }) =>
  edge ? (
    <Box
      aria-hidden
      data-tab-drop-preview={edge}
      layerStyle="dropIndicator"
      insetY="0"
      insetInlineStart={edge === "before" ? "0" : undefined}
      insetInlineEnd={edge === "after" ? "0" : undefined}
      w="1"
    />
  ) : null;

export const WorkbenchRegionTab = (props: WorkbenchRegionTabProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, placement, activeWidgetId, disabled = false, sortable = false } = props;
  const tabs = useTabsContext();
  const triggerId = tabs.getTriggerProps({ value: placement.widgetId }).id!;
  const behavior = useRegionTab(props, triggerId);
  const { snapshot, drag, target } = behavior;
  const label = snapshot.label ?? placement.resource?.label ?? placement.title ?? placement.contributionId;
  const labelId = `workbench-tab-label-${placement.widgetId}`;
  const labelRef = useRef<HTMLSpanElement>(null);
  const icon = tabIconName(props, snapshot.icon);
  const active = placement.widgetId === activeWidgetId;
  const { unsaved } = snapshot;
  const describedBy = tabDescription(labelId, !!placement.resource, unsaved);
  return (
    <>
      <Box
        ref={(node: HTMLDivElement | null) => {
          drag.setNodeRef(node);
          target.setNodeRef(node);
        }}
        position="relative"
        data-workbench-tab={placement.widgetId}
        {...reorderMotion({ ...drag, transform: null }, props.shift ?? 0, true, "2xs")}
        style={{ opacity: drag.isDragging ? 0 : undefined }}
        css={{ "&:has([data-keyboard-tab-shortcut])": { minWidth: "min-content" } }}
        minW={placement.closable ? "tab-min" : undefined}
        flex={placement.closable ? "1 1 0" : "0 0 auto"}
        maxW="fit-content"
        className="group"
      >
        <TabDropPreview edge={props.dropEdge} />
        <RegionTabTooltip shortcut={props.previewShortcut} label={label} detail={snapshot.tooltip} labelRef={labelRef}>
          <Tabs.Trigger
            id={triggerId}
            value={placement.widgetId}
            aria-labelledby={labelId}
            aria-describedby={describedBy}
            disabled={disabled}
            aria-haspopup="menu"
            aria-expanded={behavior.menu.api.open}
            data-keyboard-selected={props.keyboardSelected ? "" : undefined}
            aria-keyshortcuts={sortable ? "Alt+ArrowLeft Alt+ArrowRight Shift+F10" : "Shift+F10"}
            fontStyle={placement.tabRetention === "preview" ? "italic" : undefined}
            w="full"
            {...drag.listeners}
            onKeyDown={behavior.onKeyDown}
            onContextMenu={behavior.onContextMenu}
            onPointerDown={behavior.onPointerDown}
            onPointerMove={behavior.onPointerMove}
            onPointerUp={behavior.onPointerUp}
            onPointerCancel={behavior.onPointerCancel}
            onClickCapture={behavior.onClick}
          >
            {props.shortcut ? (
              <span aria-hidden="true" data-keyboard-tab-shortcut>
                <PaletteShortcut binding={props.shortcut} />
              </span>
            ) : null}
            <TabIcon
              indicator={
                snapshot.indicator ??
                (placement.resource?.icon
                  ? {
                      icon: placement.resource.icon,
                      color: placement.resource.iconColor,
                      label: placement.resource.iconLabel,
                    }
                  : undefined)
              }
              icon={icon}
            />
            <Text asChild>
              <span ref={labelRef} id={labelId} data-tab-label>
                {label}
              </span>
            </Text>
            {placement.resource ? (
              <ActivityDot id={`${labelId}-activity`} workbench={workbench} resource={placement.resource} />
            ) : null}
            {unsaved ? <UnsavedChangesDot id={`${labelId}-unsaved`} label={translate("unsavedChanges")} /> : null}
            {placement.closable ? (
              <CloseButton
                as="span"
                role="button"
                aria-label={translate("closeNamed", { name: label })}
                aria-disabled={disabled}
                data-tab-close
                size="2xs"
                boxSize="4"
                minW="4"
                p="0"
                borderRadius="2xs"
                flexShrink={0}
                me="-1"
                opacity={active ? 1 : 0}
                pointerEvents={active ? "auto" : "none"}
                color="fg.muted"
                _groupHover={{ opacity: 1, pointerEvents: "auto" }}
                _groupFocusWithin={{ opacity: 1, pointerEvents: "auto" }}
                onPointerDown={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  if (disabled) return;
                  void runUserAction(workbench, translate("closeTab"), () =>
                    closeWorkbenchTab(workbench, placement.widgetId, placement.placementIdentity),
                  );
                }}
              />
            ) : null}
          </Tabs.Trigger>
        </RegionTabTooltip>
      </Box>
      <RegionTabMenu
        menu={behavior.menu}
        label={label}
        groups={snapshot.menu ?? []}
        placement={placement}
        region={props.region}
        workbench={workbench}
      />
    </>
  );
};
