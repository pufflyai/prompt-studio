import { defineRecipe } from "@chakra-ui/react";
import { flatBevel } from "../geometry";

const filterSegment = {
  ...flatBevel,
  color: "fg",
  bg: "transparent",
  borderRadius: "0",
  border: "none",
  borderRightWidth: "1px",
  borderRightStyle: "solid",
  borderRightColor: "border.subtle",
  _hover: { bg: "bg.hover" },
  _expanded: { bg: "bg.active" },
};

export const buttonRecipe = defineRecipe({
  base: {
    borderRadius: "xs",
    transition: "all 0.1s ease-in-out",
    fontFamily: "label",
    fontWeight: "500",
    color: "fg",
    bg: "bg",
    borderColor: "border",
    focusRingColor: "border.accent-light",
    _disabled: {
      opacity: 1,
      color: "fg.subtle",
      bg: "bg.muted",
      _hover: { bg: "bg.muted" },
    },
    _loading: {
      opacity: 1,
      color: "fg.subtle",
      bg: "bg.muted",
      _hover: { bg: "bg.muted" },
    },
  },
  variants: {
    variant: {
      "display-primary": {
        bg: "blacks.900",
        color: "fg.inverted",
        outline: "none",
        border: "none",
        _hover: { bg: "blacks.800" },
      },
      "display-outline": {
        bg: "transparent",
        color: "fg",
        border: "2px solid {fg}",
        _hover: { bg: "bg.hover" },
        _active: { bg: "bg.active" },
      },
      "display-ghost": {
        ...flatBevel,
        bg: "transparent",
        color: "fg",
        _hover: { bg: "bg.hover" },
        _active: { bg: "bg.active" },
      },
      "display-link": {
        ...flatBevel,
        bg: "transparent",
        color: "fg",
        border: "none",
        _hover: { textDecoration: "underline" },
        _active: { textDecoration: "underline" },
      },
      primary: {
        color: "fg.button.primary.default",
        bg: "bg.button.primary.default",
        border: "none",
        _hover: {
          "&:not(:active, [data-active])": { bg: "bg.button.primary.hover", color: "fg.button.primary.hover" },
        },
        _active: { bg: "bg.button.primary.pressed", color: "fg.button.primary.pressed" },
      },
      // Neutral at rest so a row of actions stays calm; it turns red only when the pointer or
      // keyboard focus reaches it, right before the click.
      destructive: {
        color: "fg",
        bg: "bg",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "border",
        "&:not(:disabled, [data-disabled])": {
          _hover: { color: "fg.error", bg: "bg.error", borderColor: "fg.error" },
          _focusVisible: { color: "fg.error", bg: "bg.error", borderColor: "fg.error", focusRingColor: "fg.error" },
          _active: { color: "blacks.50", bg: "red.700", borderColor: "red.700" },
        },
      },
      "destructive-ghost": {
        ...flatBevel,
        color: "fg.subtle",
        bg: "transparent",
        border: "none",
        "&:not(:disabled, [data-disabled])": {
          _hover: { color: "fg.error", bg: "bg.error" },
          _focusVisible: { color: "fg.error", bg: "bg.error" },
          _active: { color: "fg.error", bg: "bg.error" },
          _groupHover: { color: "fg.error", bg: "bg.error" },
        },
        _disabled: {
          color: "fg.subtle",
          bg: "transparent",
          _hover: { bg: "transparent" },
        },
      },
      outline: {
        color: "fg",
        bg: "bg",
        border: "border",
        borderColor: "border",
        _hover: { bg: "bg.hover" },
        _active: { bg: "bg.active" },
        _expanded: { bg: "bg.active" },
        _disabled: {
          opacity: 1,
          color: "fg.subtle",
          borderColor: "border",
        },
      },
      ghost: {
        ...flatBevel,
        color: "fg",
        bg: "transparent",
        border: "none",
        _hover: { bg: "bg.hover" },
        _active: { bg: "bg.active" },
        _expanded: { bg: "bg.active" },
        "&[aria-pressed=true]": {
          bg: "bg.active",
          _hover: { bg: "bg.active" },
        },
        _disabled: {
          bg: "transparent",
          _hover: { bg: "transparent" },
        },
      },
      "filter-segment": filterSegment,
      "filter-condition": { ...filterSegment, color: "fg.muted" },
      "ghost-static": {
        ...flatBevel,
        color: "fg",
        bg: "transparent",
        border: "none",
        _hover: { bg: "transparent" },
        _active: { bg: "transparent" },
      },
      subtle: {
        color: "fg",
        bg: "bg.muted",
        border: "1px solid {border}",
        _hover: { bg: "bg.hover" },
        _active: { bg: "bg.active" },
        _expanded: { bg: "bg.active" },
        _disabled: {
          opacity: 1,
          color: "fg.subtle",
          bg: "bg.muted",
          borderColor: "border",
          _hover: { bg: "bg.muted" },
        },
      },
    },
    size: {
      "2xs": {
        px: "0.375rem",
        h: "1.5rem",
        minW: "1.5rem",
        textStyle: "label/XS",
        _icon: {
          width: "0.75rem",
          height: "0.75rem",
        },
      },
      xs: {
        px: "0.5rem",
        h: "1.75rem",
        minW: "1.75rem",
        textStyle: "label/XS",
        _icon: {
          width: "0.875rem",
          height: "0.875rem",
        },
      },
      "2xl": {
        px: "1.5rem",
        h: "3.5rem",
        textStyle: "label/L/medium",
      },
      lg: {
        px: "1rem",
        h: "3rem",
        textStyle: "label/M/medium",
      },
      md: {
        textStyle: "label/M/medium",
      },
      sm: {
        px: "0.5rem",
        h: "2rem",
        minW: "2rem",
        textStyle: "label/S/medium",
      },
    },
  },

  defaultVariants: { size: "sm", variant: "outline" },
});
