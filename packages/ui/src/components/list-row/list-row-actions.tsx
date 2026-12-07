import { Fragment } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { ActionIconButton } from "./action-icon-button";
import type { ListRowAction } from "./list-row.types";
import { preventRowAccessoryDrag } from "./list-row-accessory-events";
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
            <Menu.Root key={action.id}>
              <Menu.Trigger asChild>
                <ActionIconButton
                  tooltip={action.tooltip ?? action.label}
                  aria-label={action.label}
                  disabled={action.disabled}
                >
                  {action.icon}
                </ActionIconButton>
              </Menu.Trigger>
              <Portal>
                <Menu.Positioner>
                  <Menu.Content minW="160px" bg="bg">
                    {action.menuItems.map((item) => (
                      <Fragment key={item.id}>
                        {item.separatorBefore ? <Menu.Separator /> : null}
                        <Tooltip content={item.description} disabled={!item.description}>
                          <Menu.Item
                            value={item.id}
                            disabled={item.disabled || item.readOnly}
                            onClick={() => {
                              if (!item.readOnly) item.onAction?.();
                            }}
                          >
                            <div
                              className="pstdio-row"
                              style={{
                                gap: "calc(var(--ui-spacing) * 2)",
                                minWidth: 0,
                                width: "100%",
                                justifyContent: "space-between",
                              }}
                            >
                              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)", minWidth: 0 }}>
                                {item.icon ? <div>{item.icon as never}</div> : null}
                                <div style={{ minWidth: 0 }}>{item.label}</div>
                              </div>
                              {item.endContent ? <div style={{ flexShrink: "0" }}>{item.endContent}</div> : null}
                            </div>
                          </Menu.Item>
                        </Tooltip>
                      </Fragment>
                    ))}
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>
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
