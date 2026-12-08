import { Menu, MenuContent, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export interface SessionChoiceOption {
  value: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export const SessionChoice = ({
  icon: Icon,
  label,
  outlined,
  value,
  options,
  disabled,
  onChange,
}: {
  icon?: LucideIcon;
  label: string;
  outlined?: boolean;
  value: string;
  options: readonly (string | SessionChoiceOption)[];
  disabled?: boolean;
  onChange: (choice: string) => void;
}) => {
  const choices = options.map((option) => (typeof option === "string" ? { value: option, label: option } : option));
  const selected: SessionChoiceOption | undefined = choices.find((choice) => choice.value === value);
  const selectedLabel = selected?.label ?? value;
  return (
    <Menu>
      <MenuTrigger
        type="button"
        className="pstdio-action-quiet"
        data-outlined={outlined || undefined}
        aria-label={`${label}: ${selectedLabel}`}
        disabled={disabled}
      >
        {selected?.icon ?? (Icon && <Icon aria-hidden="true" />)}
        <span>{selectedLabel}</span>
        <ChevronDown aria-hidden="true" />
      </MenuTrigger>
      <MenuContent>
        <MenuRadioGroup value={value} onValueChange={onChange}>
          {choices.map((choice: SessionChoiceOption) => (
            <MenuRadioItem
              key={choice.value}
              value={choice.value}
              label={choice.label}
              disabled={choice.disabled}
              closeOnSelect
            >
              {choice.icon}
              {choice.label}
              <MenuItemIndicator keepMounted>
                <Check aria-hidden="true" />
              </MenuItemIndicator>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};
