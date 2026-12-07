import { Button } from "@ui-sdk/react/button";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { IconColorPickerIconOption } from "./icon-options";
import "./icon-picker.css";

export interface IconPickerGridProps {
  value?: string | null;
  options: readonly IconColorPickerIconOption[];
  color?: string;
  disabled?: boolean;
  onChange(value: string | null): void;
}

export const IconPickerGrid = ({ value, options, color, disabled, onChange }: IconPickerGridProps) => (
  <div className="pstdio-icon-picker-grid">
    {options.map(({ value: id, label, icon: Icon }) => {
      const selected = id === value;
      return (
        <Button
          key={id ?? "none"}
          type="button"
          data-variant="ghost"
          className="pstdio-icon-option"
          disabled={disabled}
          aria-label={label}
          aria-pressed={selected}
          style={{ color: selected && color ? semanticUiColor(`${color}.500`) : undefined }}
          onClick={() => onChange(id)}
        >
          <Icon />
        </Button>
      );
    })}
  </div>
);
