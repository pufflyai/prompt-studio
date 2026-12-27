import { defineSlotRecipe } from "@chakra-ui/react";
import { menuAnatomy } from "@chakra-ui/react/anatomy";

/**
 * Text colors for an item in a given state. Row content (labels, icons, descriptions) picks its own
 * `fg`, `fg.muted` or `fg.menu-item.secondary`, so those are pointed at the state's text color too:
 * otherwise a theme whose highlight is light (8-bit's yellow) keeps light text on it.
 */
const itemText = (state: "hover" | "focus") => {
  const text = `var(--chakra-colors-fg-menu-item-${state})`;
  const soft = `color-mix(in srgb, ${text} 72%, var(--chakra-colors-bg-menu-item-${state}))`;
  return {
    color: `fg.menu-item.${state}`,
    "--chakra-colors-fg": text,
    "--chakra-colors-fg-muted": soft,
    "--chakra-colors-fg-subtle": soft,
    "--chakra-colors-fg-menu-item-secondary": soft,
  };
};

/** Like the destructive button: neutral at rest, red once the pointer or keyboard reaches it. */
const destructiveItem = {
  bg: "bg.error",
  color: "fg.error",
  "--chakra-colors-fg": "var(--chakra-colors-fg-error)",
  "--chakra-colors-fg-muted": "var(--chakra-colors-fg-error)",
};

const highlightedItem = { bg: "bg.menu-item.hover", ...itemText("hover") };

export const menuSlotRecipe = defineSlotRecipe({
  slots: menuAnatomy.keys(),
  base: {
    itemGroupLabel: {
      ml: "{2xs}",
      textStyle: "label/S/regular",
      fontWeight: "normal",
      color: "fg.muted",
    },

    item: {
      width: "full",
      minWidth: "0",
      maxWidth: "full",
      minH: "1.75rem",
      h: "auto",
      display: "flex",
      alignItems: "center",
      justifyContent: "flex-start",
      gap: "xs",
      px: "sm",
      py: "2xs",
      borderRadius: "2xs",
      bg: "transparent",
      color: "fg.menu-item.default",
      textStyle: "label/S/regular",
      cursor: "pointer",
      overflow: "hidden",
      textAlign: "left",
      textDecoration: "none",
      // Searchable menus track pointer and keyboard movement through the same highlighted row.
      _hover: { "&:not([data-searchable-menu-row])": highlightedItem },
      _highlighted: highlightedItem,
      _focusVisible: { bg: "bg.menu-item.focus", ...itemText("focus") },
      "&[data-type]": { ps: "sm" },
      "&[data-destructive]:not([data-disabled])": {
        _hover: destructiveItem,
        _highlighted: destructiveItem,
        _focusVisible: destructiveItem,
      },
      _disabled: {
        cursor: "not-allowed",
        color: "fg.muted",
      },
    },

    itemIndicator: {
      boxSize: "3.5",
      "& svg": { boxSize: "full" },
      position: "static",
      insetStart: "auto",
      top: "auto",
      transform: "none",
      marginInlineStart: "auto",
      order: 1,
      flexShrink: 0,
    },

    itemText: { flex: "1", minWidth: "0", textAlign: "left" },
    itemCommand: { marginInlineStart: "auto" },

    // Rows sit inside the menu's padding. A separator still reaches both edges.
    separator: {
      my: "2xs",
      mx: "-2xs",
      borderColor: "border.subtle",
    },

    content: {
      display: "flex",
      flexDirection: "column",
      // As wide as its longest row, within limits.
      width: "max-content",
      minWidth: "10rem",
      maxWidth: "20rem",
      // Keeps the menu off the edge of the panel it opens from.
      my: "2xs",
      gap: "0",
      borderRadius: "xs",
      p: "2xs",
      bg: "bg.menu-item.default",
      borderWidth: "1px",
      borderStyle: "solid",
      borderColor: "border.subtle",
      textStyle: "label/M/regular",
    },
  },
  variants: {
    size: {
      sm: { item: { px: "sm" } },
      md: { item: { px: "sm" } },
    },
    variant: {
      references: {
        content: {
          bg: "bg",
          p: "0",
          overflow: "hidden",
          minWidth: "0",
          maxWidth: "none",
          zIndex: "popover",
          "& [role=status]": { px: "sm", py: "xs", color: "fg.muted" },
        },
      },
      commands: {
        content: { minWidth: "0", maxWidth: "none", p: "0", zIndex: "popover" },
        item: {
          _highlighted: {
            ...highlightedItem,
            "& [data-command-description]": { color: "inherit" },
          },
          _hover: { "& [data-command-description]": { color: "inherit" } },
        },
        itemText: { flex: "0 1 auto" },
        itemCommand: { flex: "1", minWidth: "0", color: "fg.menu-item.secondary" },
      },
      // Chakra's inherited variants otherwise replace the base highlight background.
      subtle: { item: { _highlighted: highlightedItem } },
      solid: { item: { _highlighted: highlightedItem } },
      panel: {
        content: {
          p: "0",
          width: "64",
          minWidth: "64",
          maxWidth: "64",
          // Embedded and virtualized content need a definite viewport to render their rows.
          "&:has(iframe, [data-tree-list-virtual])": {
            h: "64",
            maxH: "var(--available-height)",
          },
        },
      },
    },
  },
});
