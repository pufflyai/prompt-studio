import { defineSlotRecipe } from "@chakra-ui/react";
import { alertAnatomy } from "@chakra-ui/react/anatomy";

const rootDensity = { px: "xs", py: "2xs", gap: "xs" };

export const alertSlotRecipe = defineSlotRecipe({
  slots: alertAnatomy.keys(),
  base: {
    root: {
      ...rootDensity,
      borderRadius: "xs",
      alignItems: "flex-start",
      minH: "0",
      minW: "0",
      maxW: "full",
      maxH: "alert-max-height",
      overflow: "hidden",
      "& [data-alert-link]": { display: "inline", color: "inherit", textDecoration: "underline" },
      "& [data-scope=scroll-area][data-part=scrollbar]": {
        color: "inherit",
        margin: "0",
        "--thumb-bg": "currentColor",
        "&:is(:hover, :active)": { "--thumb-bg": "currentColor" },
      },
      "& .chakra-button": {
        color: "inherit",
        bg: "transparent",
        maxWidth: "full",
        height: "auto",
        minHeight: "6",
        whiteSpace: "normal",
        overflowWrap: "anywhere",
        "&:not(:disabled, [data-disabled])": {
          _hover: { "&:not(:active, [data-active])": { bg: "currentColor/10" } },
          _focusVisible: { bg: "currentColor/10", outlineColor: "currentColor" },
          _active: { bg: "currentColor/20" },
        },
      },
    },
    indicator: {
      mt: "2xs",
    },
    content: {
      gap: "0",
      minWidth: "0",
      minHeight: "0",
      alignSelf: "stretch",
    },
    title: {
      textStyle: "label/M/medium",
      // A fractional title height can trap the next wheel gesture at the bottom in Chromium.
      lineHeight: "round(up, 1.5em, 1px)",
      py: "0.5",
      overflowWrap: "anywhere",
      whiteSpace: "pre-wrap",
    },
    description: {
      textStyle: "paragraph/S/regular",
      overflowWrap: "anywhere",
      whiteSpace: "pre-wrap",
      "& pre": { whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
    },
  },
  variants: {
    status: { info: {}, success: {}, warning: {}, error: {}, neutral: {} },
    variant: { subtle: {}, surface: {}, outline: {}, solid: {} },
    size: {
      sm: {
        root: { ...rootDensity, w: "fit-content", maxW: "full", shadow: "sm" },
        indicator: { boxSize: "4" },
        title: { textStyle: "label/S/medium" },
        description: { textStyle: "paragraph/XS/regular" },
      },
      md: { root: rootDensity },
      lg: { root: rootDensity },
    },
  },
  compoundVariants: [
    {
      status: "info",
      variant: "subtle",
      css: {
        root: {
          bg: "bg.info",
          color: "fg.info",
        },
        indicator: {
          color: "fg.info",
        },
      },
    },
    {
      status: "success",
      variant: "subtle",
      css: {
        root: {
          bg: "bg.success",
          color: "fg.success",
        },
        indicator: {
          color: "fg.success",
        },
      },
    },
    {
      status: "warning",
      variant: "subtle",
      css: {
        root: {
          bg: "bg.warning",
          color: "fg.warning",
        },
        indicator: {
          color: "fg.warning",
        },
      },
    },
    {
      status: "error",
      variant: "subtle",
      css: {
        root: {
          bg: "bg.error",
          color: "fg.error",
        },
        indicator: {
          color: "fg.error",
        },
      },
    },
  ],
});
