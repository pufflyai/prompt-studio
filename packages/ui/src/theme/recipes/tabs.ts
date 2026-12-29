import { defineSlotRecipe } from "@chakra-ui/react";
import { tabsAnatomy } from "@chakra-ui/react/anatomy";

export const tabsSlotRecipe = defineSlotRecipe({
  slots: tabsAnatomy.keys(),
  base: {
    root: {
      "--tabs-trigger-radius": "radii.xs",
    },
    list: {
      // The inline list would otherwise grow past its container to the tabs' full labels,
      // so crowded tabs could neither shrink nor scroll.
      maxW: "full",
      gap: "2xs",
      alignItems: "center",
      justifyContent: "flex-start",
      borderBottom: "0",
      _horizontal: {
        _before: {
          borderBottomWidth: "0",
        },
      },
    },
    trigger: {
      "&[data-keyboard-selected]": {
        outline: "2px solid",
        outlineColor: "border.accent",
        outlineOffset: "-2px",
      },
      "&[data-reorderable]": { cursor: "grab", touchAction: "none" },
      "&[data-dragging]": { bg: "bg.muted", cursor: "grabbing" },
      flexShrink: "0",
      overflow: "hidden",
      // Chakra's base gives triggers a minimum width of --tabs-height, so short
      // labels such as "UI" would otherwise sit at the left of a wider tab.
      justifyContent: "center",
      // Only tabs with a close button share a crowded row; the minimum keeps the
      // icon and close button whole. Other tabs keep their content width.
      "&:has([data-tab-close])": {
        flex: "1 1 0",
        minW: "tab-min",
        maxW: "fit-content",
      },
      // Each dot widens the minimum by its size plus one gap, so spacing stays
      // the same as on other tabs and Close stays whole.
      "&:has([data-tab-close]):has([data-tab-activity], [data-tab-unsaved])": {
        minW: "calc({sizes.tab-min} + {sizes.1.5} + {spacing.2xs})",
      },
      "&:has([data-tab-close]):has([data-tab-activity]):has([data-tab-unsaved])": {
        minW: "calc({sizes.tab-min} + 2 * ({sizes.1.5} + {spacing.2xs}))",
      },
      // Keep bare-text labels on one line instead of wrapping.
      whiteSpace: "nowrap",
      "& [data-tab-label]": {
        layerStyle: "navigationLabel",
        minW: "0",
        maxW: "tab-label-max",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      },
      py: "0",
      borderRadius: "xs",
      borderWidth: "0",
      color: "fg.muted",
      bg: "transparent",
      _selected: {
        color: "fg",
        bg: "bg.muted",
      },
      _hover: {
        bg: "bg.hover",
        color: "fg",
      },
      _disabled: {
        color: "fg.subtle",
        bg: "transparent",
        _hover: {
          color: "fg.subtle",
          bg: "transparent",
        },
      },
    },
  },
  variants: {
    size: {
      xs: {
        trigger: {
          h: "1.25rem",
          px: "xs",
          gap: "2xs",
          textStyle: "label/XS/medium",
          _icon: {
            width: "0.75rem",
            height: "0.75rem",
          },
        },
      },
      sm: {
        trigger: {
          h: "1.5rem",
          px: "xs",
          gap: "2xs",
          textStyle: "label/XS/medium",
          _icon: {
            width: "0.875rem",
            height: "0.875rem",
          },
        },
      },
      md: {
        trigger: {
          h: "1.75rem",
          px: "0.5rem",
          gap: "xs",
          textStyle: "label/S/medium",
          _icon: {
            width: "0.875rem",
            height: "0.875rem",
          },
        },
      },
    },
    // Full-width strip with a bottom hairline holding the triggers, per the
    // design's Tab Strip bars.
    tray: {
      true: {
        list: {
          width: "100%",
          paddingX: "lg",
          paddingBottom: "xs",
          // Restate the base's shorthand key so the hairline survives the merge.
          borderBottom: "1px solid",
          borderBottomColor: "border.subtle",
        },
      },
    },
    variant: {
      // Saved views switch what one page shows. Their round shape keeps them apart from tabs, which switch pages.
      pill: {
        trigger: {
          px: "sm",
          borderRadius: "full",
          borderWidth: "1px",
          borderColor: "border.subtle",
          _selected: { borderColor: "transparent" },
          // A bubble holds text alone. The drop that aligns a label with an icon would push it off center.
          "& [data-tab-label]": { layerStyle: "none", top: "0" },
        },
      },
      // Sections of one page. The selected tab is open at the bottom, so it joins the section below it.
      outline: {
        list: { alignItems: "flex-end", _horizontal: { _before: { borderBottomWidth: "0" } } },
        trigger: {
          // Nearly the height of the row, so labels line up with the buttons beside them.
          h: "2.25rem",
          px: "sm",
          borderRadius: "0",
          borderTopRadius: "var(--tabs-trigger-radius)",
          borderWidth: "1px 1px 0",
          borderColor: "transparent",
          _horizontal: { marginBottom: "0", marginEnd: { _notLast: "0" }, _selected: { borderColor: "border.subtle" } },
          _selected: { bg: "bg", color: "fg", borderColor: "border.subtle", _hover: { bg: "bg" } },
        },
      },
      subtle: {
        trigger: {
          borderRadius: "var(--tabs-trigger-radius)",
          color: "fg.muted",
          bg: "transparent",
          _selected: {
            color: "fg",
            bg: "bg.muted",
          },
          _hover: {
            bg: "bg.hover",
            color: "fg",
          },
          _disabled: {
            bg: "transparent",
            color: "fg.subtle",
            _hover: {
              bg: "transparent",
              color: "fg.subtle",
            },
          },
        },
      },
    },
  },
  defaultVariants: {
    size: "xs",
    variant: "subtle",
  },
});
