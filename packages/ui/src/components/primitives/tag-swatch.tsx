import type { ComponentPropsWithoutRef } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { getIconComponent, type IconColorPickerIconOption } from "./icon-options";
import "./icon-picker.css";

export interface TagSwatchProps extends Omit<ComponentPropsWithoutRef<"span">, "color"> {
  color: string;
  icon?: string | null;
  iconOptions?: readonly IconColorPickerIconOption[];
  showIcon?: boolean;
}

export const TagSwatch = (props: TagSwatchProps) => {
  const { color, icon, iconOptions, showIcon = true, className, style, ...rest } = props;
  const Icon = icon && icon !== "circle" && showIcon ? getIconComponent(icon, iconOptions) : undefined;
  return (
    <span
      className={className ? `pstdio-tag-swatch-preview ${className}` : "pstdio-tag-swatch-preview"}
      style={{ color: semanticUiColor(`${color}.500`), ...style }}
      {...rest}
    >
      {Icon ? <Icon /> : <span aria-hidden="true" />}
    </span>
  );
};
