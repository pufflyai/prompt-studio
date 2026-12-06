import { Portal, useUiScopeViewActivity } from "@pstdio/ui";
import { IconButton } from "@pstdio/ui-core/workbench";
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Fragment } from "react";
import {
  getAnchorResource,
  type MenuPath,
  type ResourceRef,
  type WorkbenchCommandExecutionContext,
  type WorkbenchCore,
  type WorkbenchWidgetPlacement,
} from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";
import { hasCommandParameters } from "../command-palette/command-palette-params";
import { createMenuEndContent } from "../menus/command-menu-items";
import { listWorkbenchMenuItemsFromState, type WorkbenchMenuItem } from "../menus/menu-items";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { resolveWorkbenchHeaderActionGroups, resolveWorkbenchHeaderOverflowLabel } from "./header-action-items";

interface WorkbenchHeaderActionsProps {
  workbench: WorkbenchCore;
  menuPath: MenuPath;
  controlSize?: "2xs" | "xs";
  placement?: WorkbenchWidgetPlacement;
  itemIds?: readonly string[];
  iconOnly?: boolean;
}

const commandExecutionContext = (resource: ResourceRef | undefined): WorkbenchCommandExecutionContext | undefined =>
  resource ? { resource } : undefined;

const WorkbenchInlineHeaderAction = (props: {
  item: WorkbenchMenuItem;
  onSelect: (item: WorkbenchMenuItem) => void;
  controlSize: "2xs" | "xs";
  iconOnly?: boolean;
}) => {
  const { controlSize, item, onSelect, iconOnly } = props;
  const onClick = () => onSelect(item);

  if (iconOnly || (item.group !== "primary" && item.icon)) {
    return (
      <IconButton
        className="workbench-header-icon"
        data-size={controlSize}
        data-variant="ghost"
        aria-label={item.label}
        disabled={item.disabled}
        focusableWhenDisabled={false}
        onClick={onClick}
      >
        <WorkbenchIcon name={item.icon ?? "Circle"} size={iconOnly ? 14 : 16} />
      </IconButton>
    );
  }
  return (
    <Button
      className="workbench-header-command"
      data-size={controlSize}
      data-variant={item.group === "primary" ? "solid" : "subtle"}
      disabled={item.disabled}
      onClick={onClick}
    >
      {item.icon ? <WorkbenchIcon name={item.icon} size={14} /> : null}
      {item.label}
    </Button>
  );
};

export const useWorkbenchHeaderItems = (
  workbench: WorkbenchCore,
  menuPath: MenuPath,
  placement?: WorkbenchWidgetPlacement,
) => {
  const commands = useWorkbenchStore(workbench.commands.store, (state) => state.commands);
  const contextValues = useWorkbenchStore(workbench.context.store, (state) => state.values);
  const itemsByPath = useWorkbenchStore(workbench.layout.menuStore, (state) => state.itemsByPath);
  // Command handlers can read the focused panel while the page's primary resource stays unchanged.
  const layout = useWorkbenchStore(workbench.layout.store, (state) => state.layout);
  const resource = placement ? placement.resource : getAnchorResource(layout, "primary");
  const items = listWorkbenchMenuItemsFromState({ itemsByPath, commands, contextValues }, menuPath, { resource });
  return { commands, resource, items };
};

export const WorkbenchHeaderActions = (props: WorkbenchHeaderActionsProps) => {
  const { controlSize = "xs", menuPath, workbench, placement } = props;
  const { revision } = useUiScopeViewActivity();
  const { commands, resource, items } = useWorkbenchHeaderItems(workbench, menuPath, placement);
  const filtered = props.itemIds ? items.filter((item) => props.itemIds!.includes(item.id)) : items;
  const { inlineItems, overflowItems } = resolveWorkbenchHeaderActionGroups(filtered);

  // Actions whose command declares parameters collect that input through the shared
  // command params dialog (opened via the command palette store) before running;
  // parameterless actions execute immediately.
  const onSelect = (item: WorkbenchMenuItem) => {
    const command = commands[item.commandId]?.command;
    const args = item.args;
    const context = commandExecutionContext(resource);
    if (command && hasCommandParameters(command.params)) {
      workbench.commandPalette.requestParams({ record: { command }, label: item.label, args, context });
      return;
    }
    void runUserAction(workbench, item.label, () => workbench.commands.executeCommand(item.commandId, args, context));
  };

  if (items.length === 0) return null;

  return (
    // A retained view must dismiss its open menus and tooltips when the user leaves it.
    <div key={revision} className="workbench-header-actions">
      {inlineItems.map((item) => (
        <WorkbenchInlineHeaderAction
          key={item.id}
          item={item}
          onSelect={onSelect}
          controlSize={controlSize}
          iconOnly={props.iconOnly}
        />
      ))}
      {overflowItems.length > 0 ? (
        <Menu>
          <MenuTrigger
            render={<Button />}
            className="workbench-header-icon"
            data-size={controlSize}
            data-variant="ghost"
            aria-label={resolveWorkbenchHeaderOverflowLabel(overflowItems)}
          >
            <WorkbenchIcon name="MoreHorizontal" size={16} />
          </MenuTrigger>
          <Portal>
            <MenuContent className="workbench-header-overflow" align="end">
              {overflowItems.map((item) => (
                <Fragment key={item.id}>
                  {item.separatorBefore && <MenuSeparator />}
                  <MenuItem value={item.id} disabled={item.disabled} onSelect={() => onSelect(item)}>
                    {item.icon && (
                      <MenuItemIcon>
                        <WorkbenchIcon name={item.icon} size={16} />
                      </MenuItemIcon>
                    )}
                    {item.label}
                    {createMenuEndContent({ disabledReason: item.disabledReason })}
                  </MenuItem>
                </Fragment>
              ))}
            </MenuContent>
          </Portal>
        </Menu>
      ) : null}
    </div>
  );
};
