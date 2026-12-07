import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useEffect } from "react";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import { resolveIconComponent } from "../../utils/resolve-icon-component";
import { getIconComponent, type IconColorPickerIconOption, optionIcons } from "./icon-options";
import { IconPickerGrid } from "./icon-picker-grid";
import "./icon-picker.css";

export interface IconPickerProps {
  value?: string | null;
  options?: readonly IconColorPickerIconOption[];
  disabled?: boolean;
  onChange(value: string | null): void;
  "aria-label"?: string;
}

export const IconPicker = (props: IconPickerProps) => {
  const { value, options = optionIcons, disabled, onChange, "aria-label": label = "Change icon" } = props;
  const { contentRef, popover } = useScopedPopover();
  const { controller } = popover;
  useEffect(() => {
    if (disabled) controller.close();
  }, [controller, disabled]);
  const icon = value ? resolveIconComponent(value) : undefined;
  const selected = options.find((option) => option.icon === icon)?.value ?? value;
  const Icon = icon ?? getIconComponent(value, options);
  return (
    <Popover {...popover}>
      <PopoverTrigger
        data-variant="ghost"
        data-size="2xs"
        disabled={disabled}
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
      >
        <Icon />
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        side="bottom"
        align="start"
        className="pstdio-icon-picker-content"
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
      >
        <fieldset>
          <legend>Icon</legend>
          <IconPickerGrid
            value={selected}
            options={options}
            disabled={disabled}
            onChange={(next) => {
              onChange(next);
              controller.close();
            }}
          />
        </fieldset>
      </PopoverContent>
    </Popover>
  );
};
