import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";

export const SessionChoice = ({
  icon: Icon,
  label,
  outlined,
  value,
  options,
  onChange,
}: {
  icon?: LucideIcon;
  label: string;
  outlined?: boolean;
  value: string;
  options: readonly string[];
  onChange: (choice: string) => void;
}) => (
  <Menu>
    <MenuTrigger
      className="pstdio-action-quiet"
      data-outlined={outlined || undefined}
      aria-label={`${label}: ${value}`}
    >
      {Icon && <Icon aria-hidden="true" />}
      <span>{value}</span>
      <ChevronDown aria-hidden="true" />
    </MenuTrigger>
    <MenuContent>
      <MenuRadioGroup value={value} onValueChange={onChange}>
        {options.map((choice) => (
          <MenuRadioItem key={choice} value={choice} label={choice} closeOnSelect>
            <MenuItemIndicator keepMounted>
              <Check aria-hidden="true" />
            </MenuItemIndicator>
            {choice}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuContent>
  </Menu>
);
