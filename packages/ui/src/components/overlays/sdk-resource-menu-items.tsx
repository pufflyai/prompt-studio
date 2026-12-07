import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@ui-sdk/react/menu";
import { Check, ChevronRight } from "lucide-react";
import { Fragment } from "react";
import type { ResourceContextAction } from "./resource-context-menu";
import { groupResourceMenuActions } from "./resource-menu-groups";

interface SdkResourceMenuItemsProps {
  actions: ResourceContextAction[];
  closeOnSelect?: boolean;
  onSelect: (action: ResourceContextAction) => void;
}

const ResourceMenuLabel = ({ action }: { action: ResourceContextAction }) => (
  <>
    {action.icon ? <MenuItemIcon>{action.icon}</MenuItemIcon> : null}
    <span className="pstdio-resource-menu-label">
      <span>{action.label}</span>
      {action.description ? <span className="pstdio-resource-menu-description">{action.description}</span> : null}
    </span>
    {action.endContent}
    {action.isSelected ? <Check aria-hidden data-pstdio-icon="small" /> : null}
  </>
);

export const SdkResourceMenuItems = (props: SdkResourceMenuItemsProps) => {
  const { actions, closeOnSelect = true, onSelect } = props;

  return [...groupResourceMenuActions(actions)].map(([id, group], index) => (
    <Fragment key={id}>
      {index > 0 ? <MenuSeparator /> : null}
      <MenuGroup>
        {group.label ? <MenuGroupLabel>{group.label}</MenuGroupLabel> : null}
        {group.selectionMode === "single" ? (
          <MenuRadioGroup
            aria-label={group.label}
            name={id}
            value={group.actions.find((action) => action.isSelected)?.key}
            onValueChange={(value) => {
              const action = group.actions.find((action) => action.key === value);
              if (action) onSelect(action);
            }}
          >
            {group.actions.map((action) => (
              <MenuRadioItem
                key={action.key}
                value={action.key}
                label={action.label}
                disabled={action.isDisabled || action.isReadOnly}
                data-read-only={action.isReadOnly || undefined}
                closeOnSelect={action.closeOnSelect ?? closeOnSelect}
              >
                <ResourceMenuLabel action={action} />
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        ) : (
          group.actions.map((action, actionIndex) => (
            <Fragment key={action.key}>
              {actionIndex > 0 && action.separatorBefore ? <MenuSeparator /> : null}
              {action.items && !action.isDisabled && !action.isReadOnly ? (
                <MenuSub>
                  <MenuSubTrigger aria-label={action.label}>
                    <ResourceMenuLabel action={action} />
                    <ChevronRight aria-hidden data-pstdio-icon="small" />
                  </MenuSubTrigger>
                  <MenuSubContent>
                    <SdkResourceMenuItems {...props} actions={action.items} />
                  </MenuSubContent>
                </MenuSub>
              ) : (
                <MenuItem
                  value={action.key}
                  label={action.label}
                  disabled={action.isDisabled || action.isReadOnly}
                  data-read-only={action.isReadOnly || undefined}
                  destructive={action.isDestructive}
                  closeOnSelect={action.closeOnSelect ?? closeOnSelect}
                  onSelect={() => onSelect(action)}
                >
                  <ResourceMenuLabel action={action} />
                </MenuItem>
              )}
            </Fragment>
          ))
        )}
      </MenuGroup>
    </Fragment>
  ));
};
