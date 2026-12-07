import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Ban } from "lucide-react";
import type { CSSProperties } from "react";
import { IconButton, IconButtonTooltip } from "./icon-button";
import type { TagEditorColor, TagEditorIcon, TagEditorValue } from "./tag-editor-types";

const swatchStyle = (color?: string): CSSProperties =>
  ({ "--pstdio-tag-swatch-color": color ?? "var(--ui-muted-foreground)" }) as CSSProperties;

export const TagAppearancePicker = ({
  value,
  colors,
  icons,
  emptyIcon,
  container,
  disabled,
  onChange,
}: {
  value: TagEditorValue;
  colors: readonly TagEditorColor[];
  icons?: readonly TagEditorIcon[];
  emptyIcon?: Omit<TagEditorIcon, "id">;
  container?: HTMLElement | null;
  disabled?: boolean;
  onChange: (patch: Partial<TagEditorValue>) => void;
}) => {
  const color = colors.find(({ id }) => id === value.color);
  const icon = icons?.find(({ id }) => id === value.icon);
  return (
    <Popover container={container}>
      <IconButtonTooltip label={`Change ${value.name} appearance`}>
        <PopoverTrigger
          aria-description={[color?.label, icon?.label].filter(Boolean).join(", ")}
          className="pstdio-tag-swatch"
          style={swatchStyle(color?.color)}
          disabled={disabled}
        >
          {icon?.icon ?? <span aria-hidden="true" />}
        </PopoverTrigger>
      </IconButtonTooltip>
      <PopoverContent className="pstdio-tag-appearance" side="bottom" align="start" aria-label="Tag appearance">
        <fieldset>
          <legend>Color</legend>
          <div className="pstdio-tag-options">
            {colors.map(({ id, label, color }) => (
              <IconButton
                key={id}
                aria-label={label}
                aria-pressed={id === value.color}
                className="pstdio-tag-color"
                style={swatchStyle(color)}
                onClick={() => onChange({ color: id })}
              />
            ))}
          </div>
        </fieldset>
        {icons && (
          <fieldset>
            <legend>Icon</legend>
            <div className="pstdio-tag-options">
              <IconButton
                aria-label={emptyIcon?.label ?? "No icon"}
                aria-pressed={!icon}
                data-variant="ghost"
                onClick={() => onChange({ icon: null })}
              >
                {emptyIcon?.icon ?? <Ban aria-hidden="true" data-pstdio-icon="small" />}
              </IconButton>
              {icons.map(({ id, label, icon }) => (
                <IconButton
                  key={id}
                  aria-label={label}
                  aria-pressed={value.icon === id}
                  data-variant="ghost"
                  onClick={() => onChange({ icon: id })}
                >
                  {icon}
                </IconButton>
              ))}
            </div>
          </fieldset>
        )}
      </PopoverContent>
    </Popover>
  );
};
