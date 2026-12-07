import { ResourceActionMenu } from "../overlays/resource-action-menu";
import { ActionIconButton } from "./action-icon-button";
import type { ListRowAction } from "./list-row.types";
import { preventRowAccessoryDrag } from "./list-row-accessory-events";
import { toListRowMenuAction } from "./list-row-menu";
import { SearchableActionMenu } from "./searchable-action-menu";

interface RowActionsProps {
  actions: ListRowAction[];
  context: { sectionId?: string; nodeId?: string };
  alwaysVisible?: boolean;
}

export const RowActions = (props: RowActionsProps) => {
  const { actions, alwaysVisible = false, context } = props;
  if (actions.length === 0) return null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The wrapper contains button events so they do not activate the row.
    <div
      className="pstdio-list-row-actions"
      data-hover-only={!alwaysVisible || undefined}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onMouseDown={preventRowAccessoryDrag}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {actions.map((action) => {
        if (action.menuItems && action.menuItems.length >= 8) {
          return <SearchableActionMenu key={action.id} action={action} />;
        }

        if (action.menuItems && action.menuItems.length > 0) {
          return (
            <ResourceActionMenu
              key={action.id}
              contentMinWidth="10rem"
              actions={action.menuItems.map(toListRowMenuAction)}
            >
              <ActionIconButton
                tooltip={action.tooltip ?? action.label}
                aria-label={action.label}
                disabled={action.disabled}
              >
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
            disabled={action.disabled}
            aria-pressed={action.pressed}
            onClick={(event) => {
              event.stopPropagation();
              action.onAction?.(context);
            }}
          >
            {action.icon}
          </ActionIconButton>
        );
      })}
    </div>
  );
};
