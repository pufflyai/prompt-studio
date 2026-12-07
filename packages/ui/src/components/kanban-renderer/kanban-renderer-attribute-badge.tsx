import { Menu, MenuCheckboxItem, MenuContent, MenuItemIcon, MenuItemIndicator, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown } from "lucide-react";
import { getIconComponent } from "@/components/primitives/icon-options";
import { useUiPortalContainer } from "@/utils/ui-scope";
import type { AttributeBadge } from "./kanban-renderer-helpers";
import "./collection-badge.css";

interface KanbanRendererAttributeBadgeProps {
  badge: AttributeBadge;
  onChange?: (attributeId: string, value: unknown) => void;
}

const stopRowActivation = (event: { stopPropagation: () => void }) => event.stopPropagation();
const paletteColor = (color?: string) => `var(--pstdio-tag-${color ?? "gray"}, var(--ui-muted-foreground))`;

export const KanbanRendererAttributeBadge = (props: KanbanRendererAttributeBadgeProps) => {
  const { badge, onChange } = props;
  const container = useUiPortalContainer();
  const options = badge.options ?? [];
  const canEdit = Boolean(onChange && badge.isEditable && options.length > 0);
  const values = Array.isArray(badge.value) ? badge.value : undefined;
  const BadgeIcon = badge.icon ? getIconComponent(badge.icon) : undefined;
  const badgeContent = (
    <>
      {BadgeIcon ? (
        <span className="pstdio-collection-badge-glyph" style={{ color: paletteColor(badge.color) }} aria-hidden>
          <BadgeIcon />
        </span>
      ) : null}
      <span className="pstdio-collection-badge-label">{badge.label}</span>
      {canEdit ? <ChevronDown size={12} aria-hidden /> : null}
    </>
  );
  if (!canEdit) return <span className="pstdio-collection-badge">{badgeContent}</span>;

  const rowInteractionProps = {
    onClick: stopRowActivation,
    onPointerDown: stopRowActivation,
    onKeyDown: stopRowActivation,
  };
  return (
    <Menu container={container}>
      <MenuTrigger
        render={
          <button className="pstdio-collection-badge" type="button" {...rowInteractionProps}>
            {badgeContent}
          </button>
        }
      />
      <MenuContent className="pstdio-resource-menu" style={{ minWidth: "180px" }} {...rowInteractionProps}>
        {options.map((option) => {
          const OptionIcon = getIconComponent(option.icon);
          const label = (
            <>
              <MenuItemIcon style={{ color: paletteColor(option.color) }} aria-hidden>
                <OptionIcon />
              </MenuItemIcon>
              {option.label}
            </>
          );
          return (
            <MenuCheckboxItem
              key={option.value}
              value={option.value}
              label={option.label}
              checked={values ? values.includes(option.value) : badge.value === option.value}
              closeOnSelect={!values}
              onCheckedChange={(checked) => {
                // A single optional value can also be toggled off.
                let next: string | string[];
                if (values)
                  next = checked ? [...values, option.value] : values.filter((value) => value !== option.value);
                else next = checked ? option.value : "";
                onChange?.(badge.attributeId, next);
              }}
            >
              {label}
              <MenuItemIndicator>
                <Check size={14} aria-hidden />
              </MenuItemIndicator>
            </MenuCheckboxItem>
          );
        })}
      </MenuContent>
    </Menu>
  );
};
