import { Button } from "@ui-sdk/react/button";
import { ChevronRight } from "lucide-react";
import type { FocusEventHandler, MouseEvent as ReactMouseEvent } from "react";
import { ActionIconButton } from "../list-row/action-icon-button";
import { createResourceContextActions } from "../list-row/list-row-chrome";
import { SearchableActionMenu } from "../list-row/searchable-action-menu";
import { ResourceActionMenu, ResourceContextMenu } from "../overlays/resource-context-menu";
import type { TreeListAction, TreeListSection } from "./tree-list.types";
import { TreeListInlineInputRow } from "./tree-list-inline-input";
import "./tree-list.css";

interface TreeListSectionActionsProps {
  sectionId: string;
  actions: TreeListAction[];
}

const TreeListSectionActions = (props: TreeListSectionActionsProps) => {
  const { sectionId, actions } = props;
  if (actions.length === 0) return null;

  return (
    <div className="pstdio-tree-section-actions">
      {actions.map((action) => {
        if (action.menuItems && action.menuItems.length >= 8) {
          return <SearchableActionMenu key={action.id} action={action} />;
        }
        if (action.menuItems && action.menuItems.length > 0) {
          return (
            <ResourceActionMenu key={action.id} actions={createResourceContextActions(action.menuItems)}>
              <ActionIconButton tooltip={action.tooltip ?? action.label} aria-label={action.label}>
                {action.icon}
              </ActionIconButton>
            </ResourceActionMenu>
          );
        }
        return (
          <ActionIconButton
            key={action.id}
            tooltip={action.tooltip ?? action.label}
            aria-label={action.label}
            onClick={() => action.onAction?.({ sectionId })}
          >
            {action.icon}
          </ActionIconButton>
        );
      })}
    </div>
  );
};

interface TreeListSectionHeaderProps {
  section: TreeListSection;
  collapsible: boolean;
  expanded: boolean;
  focusId: string;
  tabIndex: number;
  onFocus: FocusEventHandler<HTMLElement>;
  onToggle: () => void;
  onContextMenu?: (event: ReactMouseEvent<HTMLElement>, sectionId: string) => void;
}

export const TreeListSectionHeader = (props: TreeListSectionHeaderProps) => {
  const { section, collapsible, expanded, focusId, tabIndex, onFocus, onToggle, onContextMenu } = props;

  if (section.inlineInput) {
    return <TreeListInlineInputRow input={section.inlineInput} level={0} />;
  }

  const contextActions = createResourceContextActions(section.contextMenuItems ?? []);
  const heading = (
    <>
      {section.icon}
      <span className="pstdio-tree-section-label">{section.label}</span>
      {collapsible ? (
        <ChevronRight className="pstdio-tree-section-chevron" size={14} data-open={expanded} aria-hidden />
      ) : null}
    </>
  );

  return (
    <ResourceContextMenu actions={contextActions}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: The context-menu trigger supplies the keyboard gesture. */}
      <div
        className="pstdio-tree-section-header"
        onContextMenu={
          onContextMenu
            ? (event) => {
                event.preventDefault();
                onContextMenu(event, section.id);
              }
            : undefined
        }
      >
        {collapsible ? (
          <Button
            className="pstdio-tree-section-heading"
            data-variant="ghost"
            tabIndex={tabIndex}
            data-tree-list-focus-id={focusId}
            aria-expanded={expanded}
            onFocus={onFocus}
            onClick={onToggle}
          >
            {heading}
          </Button>
        ) : (
          <div className="pstdio-tree-section-heading">{heading}</div>
        )}
        <TreeListSectionActions sectionId={section.id} actions={section.actions ?? []} />
      </div>
    </ResourceContextMenu>
  );
};
