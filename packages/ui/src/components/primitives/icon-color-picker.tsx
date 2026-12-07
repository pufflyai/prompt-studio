import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { useScopedPopover } from "@/utils/use-scoped-popover";
import { type IconColorPickerIconOption, optionColors, optionIcons } from "./icon-options";
import { IconPickerGrid } from "./icon-picker-grid";
import { TagSwatch } from "./tag-swatch";
import "./icon-picker.css";

export interface IconColorPickerProps {
  color: string;
  colorOptions?: readonly string[];
  icon?: string | null;
  iconOptions?: readonly IconColorPickerIconOption[];
  onColorChange: (color: string) => void;
  onIconChange?: (icon: string | null) => void;
  disabled?: boolean;
  showIcons?: boolean;
  colorLabel?: string;
  iconLabel?: string;
  "aria-label"?: string;
}

export const IconColorPicker = (props: IconColorPickerProps) => {
  const {
    color,
    colorOptions = optionColors,
    icon,
    iconOptions = optionIcons,
    onColorChange,
    onIconChange,
    disabled,
    showIcons = true,
    colorLabel = "Color",
    iconLabel = "Icon",
    "aria-label": ariaLabel = "Pick color and icon",
  } = props;
  const { contentRef, popover } = useScopedPopover();
  const selectedIcon = icon === "circle" ? null : (icon ?? null);
  return (
    <Popover {...popover}>
      <PopoverTrigger className="pstdio-tag-swatch-button" aria-label={ariaLabel} disabled={disabled}>
        <TagSwatch color={color} icon={icon} iconOptions={iconOptions} showIcon={showIcons} />
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        side="bottom"
        align="start"
        className="pstdio-icon-picker-content"
        data-color-only={!showIcons || undefined}
        aria-label={ariaLabel}
      >
        <fieldset>
          <legend>{colorLabel}</legend>
          <div className="pstdio-color-picker-grid">
            {colorOptions.map((optionColor) => (
              <button
                key={optionColor}
                type="button"
                className="pstdio-color-option"
                style={{ backgroundColor: semanticUiColor(`${optionColor}.500`) }}
                aria-label={optionColor}
                aria-pressed={optionColor === color}
                onClick={() => onColorChange(optionColor)}
              />
            ))}
          </div>
        </fieldset>
        {showIcons && (
          <fieldset>
            <legend>{iconLabel}</legend>
            <IconPickerGrid
              value={selectedIcon}
              options={iconOptions}
              color={color}
              onChange={(value) => onIconChange?.(value)}
            />
          </fieldset>
        )}
      </PopoverContent>
    </Popover>
  );
};
