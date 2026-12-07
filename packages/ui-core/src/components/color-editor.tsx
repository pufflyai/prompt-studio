import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
} from "@ui-sdk/react/color-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import type { ComponentProps, Ref } from "react";
import { IconButtonTooltip } from "./icon-button";

type ColorEditorProps = Pick<
  ComponentProps<typeof ColorPicker>,
  "value" | "defaultValue" | "onValueChange" | "onValueCommit" | "readOnly" | "disabled" | "format" | "style"
> & {
  label: string;
  inputId?: string;
  size?: "xs" | "sm";
  popover?: Omit<ComponentProps<typeof Popover>, "children">;
  popoverContentRef?: Ref<HTMLDivElement>;
};

export const ColorEditor = ({
  label,
  inputId,
  readOnly,
  disabled,
  size,
  popover,
  popoverContentRef,
  ...props
}: ColorEditorProps) => (
  <ColorPicker {...props} className="pstdio-color-editor" aria-label={label} readOnly={readOnly} disabled={disabled}>
    <Popover {...popover}>
      <div className="pstdio-color-editor-control">
        <ColorPickerInput id={inputId} aria-label={label} data-size={size} />
        {readOnly || disabled ? (
          <ColorPickerSwatch />
        ) : (
          <IconButtonTooltip label={`Choose ${label.toLowerCase()}`}>
            <PopoverTrigger className="pstdio-color-editor-trigger">
              <ColorPickerSwatch />
            </PopoverTrigger>
          </IconButtonTooltip>
        )}
      </div>
      <PopoverContent
        ref={popoverContentRef}
        className="pstdio-color-editor-panel"
        aria-label={`Choose ${label.toLowerCase()}`}
        align="end"
      >
        <ColorPickerArea>
          <ColorPickerAreaThumb />
        </ColorPickerArea>
        <ColorPickerSlider channel="hue">
          <ColorPickerSliderThumb />
        </ColorPickerSlider>
        <ColorPickerSlider channel="alpha">
          <ColorPickerSliderThumb />
        </ColorPickerSlider>
        <ColorPickerSwatch />
      </PopoverContent>
    </Popover>
  </ColorPicker>
);
