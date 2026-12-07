import type { HeaderProps } from "@pstdio/ui";
import type { MenuHeaderPosition } from "../../model/controllers/panel-menus/menu-header-settings";

export const menuHeaderGeometry = (position: MenuHeaderPosition): Pick<HeaderProps, "style"> => {
  const horizontal = position === "top" || position === "bottom";
  return {
    style: {
      position: "relative",
      width: horizontal ? "100%" : "2rem",
      height: horizontal ? undefined : "100%",
      paddingBlock: horizontal ? undefined : "var(--pstdio-space-2xs)",
      paddingInline: horizontal ? undefined : 0,
      borderBottomWidth: position === "top" ? 1 : 0,
      borderTopWidth: position === "bottom" ? 1 : 0,
      borderRightWidth: position === "left" ? 1 : 0,
      borderLeftWidth: position === "right" ? 1 : 0,
    },
  };
};
