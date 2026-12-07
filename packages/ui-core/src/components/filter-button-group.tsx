import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Check, X } from "lucide-react";
import type { ReactNode } from "react";
import type { FilterOperator } from "./collection-filter-state";
import { IconButton } from "./icon-button";

const operators = [
  { value: "is", label: "is" },
  { value: "is-not", label: "is not" },
] as const;

export interface FilterButtonGroupProps {
  label: string;
  icon?: ReactNode;
  operator?: FilterOperator;
  onOperatorChange?: (operator: FilterOperator) => void;
  options: readonly { id: string; label: string }[];
  selected: readonly string[];
  onChange: (selected: string[]) => void;
}

export const FilterButtonGroup = ({
  label,
  icon,
  operator = "is",
  onOperatorChange,
  options,
  selected,
  onChange,
}: FilterButtonGroupProps) => {
  const values = selected.map((id) => options.find((option) => option.id === id)?.label ?? id).join(", ");
  const name = label.toLowerCase();
  const condition = operator === "is-not" ? "is not" : "is";
  return (
    <fieldset aria-label={`${label} filter`} className="pstdio-filter-button-group">
      <span className="pstdio-filter-field">
        {icon}
        {label}
      </span>
      {onOperatorChange ? (
        <Menu>
          <MenuTrigger aria-label={`Change ${name} operator: ${condition}`} className="pstdio-filter-operator">
            <span>{condition}</span>
          </MenuTrigger>
          <MenuContent className="pstdio-collection-menu" aria-label={`${label} operators`}>
            <MenuRadioGroup
              value={operator}
              onValueChange={(next) => {
                const chosen = operators.find(({ value }) => value === next);
                if (chosen) onOperatorChange(chosen.value);
              }}
            >
              {operators.map(({ value, label }) => (
                <MenuRadioItem key={value} value={value} closeOnSelect>
                  <MenuItemIndicator>
                    <Check aria-hidden="true" data-pstdio-icon="small" />
                  </MenuItemIndicator>
                  {label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      ) : (
        <span className="pstdio-filter-operator">{condition}</span>
      )}
      <Menu>
        <MenuTrigger aria-label={`Edit ${name} values`} title={values} className="pstdio-filter-edit">
          <span>{values}</span>
        </MenuTrigger>
        <MenuContent className="pstdio-collection-menu" aria-label={`${label} values`}>
          {options.map(({ id, label }) => (
            <MenuCheckboxItem
              key={id}
              value={id}
              checked={selected.includes(id)}
              closeOnSelect={false}
              onCheckedChange={(checked) =>
                onChange(checked ? [...selected, id] : selected.filter((entry) => entry !== id))
              }
            >
              <MenuItemIndicator>
                <Check aria-hidden="true" data-pstdio-icon="small" />
              </MenuItemIndicator>
              {label}
            </MenuCheckboxItem>
          ))}
        </MenuContent>
      </Menu>
      <IconButton aria-label={`Clear ${name} filter`} className="pstdio-filter-clear" onClick={() => onChange([])}>
        <X aria-hidden="true" data-pstdio-icon="base" />
      </IconButton>
    </fieldset>
  );
};
