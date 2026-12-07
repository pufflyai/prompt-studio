import { MenuCheckboxItem, MenuItem, MenuRadioItem } from "@ui-sdk/react/menu";
import { Check } from "lucide-react";
import type { ElementType, ReactNode } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { SearchableMenuItem } from "./searchable-menu";
import "./searchable-menu.css";

interface SearchableMenuRowProps {
  item: SearchableMenuItem;
  multiple: boolean;
  selection?: "radio" | "toggle";
  closeOnSelect: boolean;
  onSelect(): void;
}

const ItemIcon = ({ icon: Icon, compact, color }: { icon: ElementType; compact: boolean; color?: string }) => (
  <span
    className="pstdio-searchable-menu-item-icon"
    style={{ width: compact ? 12 : 14, color: semanticUiColor(color ?? "fg.muted") }}
    aria-hidden
  >
    <Icon />
  </span>
);

export const SearchableMenuRow = (props: SearchableMenuRowProps) => {
  const { item, multiple, selection, closeOnSelect, onSelect } = props;
  const icon = item.icon ? (
    <ItemIcon icon={item.icon} compact={item.variant === "compact"} color={item.iconColor} />
  ) : null;
  const checkmark = item.isSelected ? <Check size={14} aria-hidden /> : null;
  const endContent: ReactNode = multiple ? (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
      {item.secondaryLabel}
      {checkmark}
    </div>
  ) : (
    checkmark
  );
  const content = (
    <div className="pstdio-searchable-menu-item">
      <ListRow
        asChild
        id={item.id}
        role="presentation"
        variant={item.variant ?? "full-width"}
        disabled={item.isDisabled}
        tooltip={item.tooltipLabel}
        description={multiple ? undefined : item.secondaryLabel}
        label={
          multiple ? (
            <div className="pstdio-row" style={{ minWidth: 0, gap: "var(--pstdio-space-md)" }}>
              {icon}
              <span className="pstdio-searchable-menu-item-label">{item.label}</span>
            </div>
          ) : (
            item.label
          )
        }
        icon={multiple ? undefined : icon}
        endContent={endContent}
      />
    </div>
  );
  if (selection === "radio")
    return (
      <MenuRadioItem
        value={item.id}
        label={item.label}
        disabled={item.isDisabled}
        closeOnSelect={closeOnSelect}
        render={content}
      />
    );
  if (multiple || selection === "toggle")
    return (
      <MenuCheckboxItem
        value={item.id}
        label={item.label}
        checked={Boolean(item.isSelected)}
        disabled={item.isDisabled}
        onCheckedChange={onSelect}
        closeOnSelect={closeOnSelect}
        render={content}
      />
    );
  return (
    <MenuItem
      value={item.id}
      label={item.label}
      disabled={item.isDisabled}
      onSelect={onSelect}
      closeOnSelect={closeOnSelect}
      render={content}
    />
  );
};
