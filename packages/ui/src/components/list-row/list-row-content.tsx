import { Button } from "@ui-sdk/react/button";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Tooltip } from "@/components/primitives/tooltip";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { ListRowItem, RowContentProps } from "./list-row.types";
import { preventRowAccessoryDrag } from "./list-row-accessory-events";
import { RowActions } from "./list-row-actions";

export const createResourceRowActions = (item: ListRowItem, showContextMenuTrigger = false) => {
  const contextMenuItems = item.contextMenuItems ?? [];
  if (contextMenuItems.length === 0 || !showContextMenuTrigger) return item.actions ?? [];

  const inlineMenuItems =
    item.actions?.flatMap((action) =>
      action.menuItems?.length
        ? action.menuItems.map((item) => ({ ...item, disabled: action.disabled || item.disabled }))
        : [
            {
              id: action.id,
              label: action.label,
              icon: action.icon,
              disabled: action.disabled,
              onAction: () => action.onAction?.({ nodeId: item.id }),
            },
          ],
    ) ?? [];
  const inlineIds = new Set(inlineMenuItems.map((menuItem) => menuItem.id));
  const resourceMenuItems = contextMenuItems
    .filter((menuItem) => !inlineIds.has(menuItem.id))
    .map((menuItem, index) => ({
      ...menuItem,
      separatorBefore: menuItem.separatorBefore || (index === 0 && inlineMenuItems.length > 0),
    }));

  return [
    {
      id: "resource-actions",
      label: "Resource actions",
      icon: <ChevronDown data-pstdio-icon="small" aria-hidden />,
      menuItems: [...inlineMenuItems, ...resourceMenuItems],
    },
  ];
};

const RowChevron = (
  props: Pick<RowContentProps, "isExpanded" | "isDisabled" | "showChevron"> & { onToggleExpand?: () => void },
) => {
  const { isExpanded, isDisabled, showChevron, onToggleExpand } = props;
  if (!showChevron) return null;
  const glyph = <ChevronRight className="pstdio-list-row-chevron" data-open={isExpanded} aria-hidden />;

  if (!onToggleExpand) return <span className="pstdio-list-row-chevron-slot">{glyph}</span>;

  return (
    <Button
      type="button"
      data-variant="ghost"
      className="pstdio-list-row-chevron-button"
      aria-label={isExpanded ? "Collapse group" : "Expand group"}
      aria-expanded={isExpanded}
      disabled={isDisabled}
      onClick={(event) => {
        event.stopPropagation();
        onToggleExpand();
      }}
      onMouseDown={preventRowAccessoryDrag}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {glyph}
    </Button>
  );
};

const RowContent = (props: RowContentProps & { labelId: string; onToggleExpand?: () => void }) => {
  const { item, isExpanded, showChevron, isDisabled, labelId, onToggleExpand } = props;

  return (
    <div className="pstdio-list-row-content">
      <RowChevron {...{ showChevron, isExpanded, isDisabled, onToggleExpand }} />
      {item.startContent ? <div className="pstdio-list-row-start">{item.startContent}</div> : null}
      <div className="pstdio-list-row-text">
        <div className="pstdio-list-row-heading">
          {item.icon ? (
            <span className="pstdio-list-row-icon" style={{ color: semanticUiColor(item.iconColor) }}>
              {item.icon}
            </span>
          ) : null}
          {item.indicator ? (
            <Tooltip content={item.indicator.tooltip} disabled={!item.indicator.tooltip}>
              <span className="pstdio-list-row-indicator" style={{ color: semanticUiColor(item.indicator.color) }}>
                {item.indicator.icon}
              </span>
            </Tooltip>
          ) : null}
          <div
            id={labelId}
            className="pstdio-list-row-label"
            data-truncated={typeof item.label === "string" || undefined}
          >
            {item.label}
          </div>
        </div>
        {item.description ? (
          <div
            id={`${labelId}-description`}
            className="pstdio-list-row-description"
            data-truncated={typeof item.description === "string" || undefined}
          >
            {item.description}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const ListRowContent = (props: {
  labelId: string;
  item: ListRowItem;
  isExpanded: boolean;
  showChevron: boolean;
  isDisabled: boolean;
  showContextMenuTrigger: boolean;
  onToggleExpand?: () => void;
}) => {
  const { labelId, item, isDisabled, isExpanded, showChevron, showContextMenuTrigger, onToggleExpand } = props;
  const actions = createResourceRowActions(item, showContextMenuTrigger);

  return (
    <>
      <RowContent
        labelId={labelId}
        item={item}
        isExpanded={isExpanded}
        showChevron={showChevron}
        isDisabled={isDisabled}
        onToggleExpand={onToggleExpand}
      />
      {item.endContent ? (
        <div id={`${labelId}-end`} className="pstdio-list-row-end">
          {item.endContent}
        </div>
      ) : null}
      {actions.length > 0 ? (
        <RowActions
          actions={actions}
          context={{ nodeId: item.id }}
          alwaysVisible={
            item.actionsVisibility === "always" || (showContextMenuTrigger && (item.contextMenuItems?.length ?? 0) > 0)
          }
        />
      ) : null}
    </>
  );
};
