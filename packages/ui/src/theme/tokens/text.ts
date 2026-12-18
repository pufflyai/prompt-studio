import { defineTextStyles } from "@chakra-ui/react";

export const textStyles = defineTextStyles({
  "document/body": {
    value: {
      fontFamily: "document",
      fontSize:
        "calc(var(--chakra-pstdio-document-font-size, var(--chakra-font-sizes-md)) * var(--rich-text-font-scale, 1))",
      fontWeight: "400",
      lineHeight: "var(--chakra-pstdio-document-line-height, 171%)",
      letterSpacing: "0.14px",
    },
  },
  "chat/body": {
    value: {
      fontFamily: "body",
      fontSize: "calc({fontSizes.md} * 0.9)",
      fontWeight: "400",
      lineHeight: "171%",
      letterSpacing: "0.14px",
    },
  },
  "heading/dialog": {
    value: {
      fontFamily: "heading",
      fontSize: "0.9375rem",
      fontWeight: "600",
      lineHeight: "140%",
    },
  },
  brand: {
    value: {
      fontFamily: "brand",
      fontSize: "3xl",
      fontWeight: "500",
    },
  },
  "heading/display/L": {
    value: {
      fontFamily: "display",
      fontWeight: "600",
      fontSize: ["5xl", "5xl", "5xl", "6xl"],
      lineHeight: "120%",
    },
  },
  "heading/display/M": {
    value: {
      fontFamily: "display",
      fontWeight: "600",
      fontSize: ["4xl", "5xl"],
      lineHeight: "120%",
    },
  },
  "heading/display/S": {
    value: {
      fontFamily: "display",
      fontWeight: "600",
      fontSize: ["3xl", "4xl"],
      lineHeight: "120%",
    },
  },
  "heading/XL": {
    value: {
      fontFamily: "heading",
      fontSize: "5xl",
      fontWeight: "500",
      lineHeight: "120%",
    },
  },
  "heading/L": {
    value: {
      fontFamily: "heading",
      fontSize: "4xl",
      fontWeight: "500",
      lineHeight: "110%",
    },
  },
  "heading/M": {
    value: {
      fontFamily: "heading",
      fontSize: "3xl",
      fontWeight: "500",
      lineHeight: "120%",
    },
  },
  "heading/S": {
    value: {
      fontFamily: "heading",
      fontSize: "2xl",
      fontWeight: "500",
      lineHeight: "120%",
    },
  },
  "label/XL/regular": {
    value: {
      fontFamily: "label",
      fontSize: "2xl",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.16px",
    },
  },
  "label/L/regular": {
    value: {
      fontFamily: "label",
      fontSize: "lg",
      fontWeight: "400",
      lineHeight: "20px",
      letterSpacing: "0.16px",
    },
  },
  "label/L/medium": {
    value: {
      fontFamily: "label",
      fontSize: "lg",
      fontWeight: "500",
      lineHeight: "20px",
      letterSpacing: "0.16px",
    },
  },
  "label/L/medium/underline": {
    value: {
      textDecoration: "underline",
      fontFamily: "label",
      fontSize: "lg",
      fontWeight: "500",
      lineHeight: "20px",
      letterSpacing: "0.16px",
    },
  },
  "label/L/medium/uppercase": {
    value: {
      letterSpacing: "0.089rem",
      fontFamily: "label",
      fontWeight: "600",
      fontSize: "lg",
      lineHeight: "150%",
      textTransform: "uppercase",
      color: "fg.muted",
    },
  },
  "label/M/regular": {
    value: {
      fontFamily: "label",
      fontSize: "md",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.14px",
    },
  },
  "label/M/regular/underline": {
    value: {
      fontFamily: "label",
      fontSize: "md",
      fontWeight: "400",
      lineHeight: "150%",
      textDecoration: "underline",
      letterSpacing: "0.14px",
    },
  },
  "label/M/medium": {
    value: {
      fontFamily: "label",
      fontSize: "md",
      fontWeight: "500",
      lineHeight: "150%",
      letterSpacing: "0.14px",
    },
  },
  "label/S/regular": {
    value: {
      fontFamily: "label",
      fontSize: "sm",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.12px",
    },
  },
  "label/S/medium": {
    value: {
      fontFamily: "label",
      fontSize: "sm",
      fontWeight: "500",
      lineHeight: "150%",
      letterSpacing: "0.12px",
    },
  },
  "label/S/italic": {
    value: {
      fontFamily: "label",
      fontSize: "sm",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.12px",
      fontStyle: "italic",
    },
  },
  "label/XS": {
    value: {
      fontFamily: "label",
      fontSize: "xs",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.1px",
    },
  },
  "label/XS/caps": {
    value: {
      fontFamily: "label",
      fontSize: "xs",
      fontWeight: "600",
      lineHeight: "150%",
      letterSpacing: "0.9px",
      textTransform: "uppercase",
    },
  },

  "label/XS/medium": {
    value: {
      fontFamily: "label",
      fontSize: "xs",
      fontWeight: "500",
      lineHeight: "150%",
      letterSpacing: "0.1px",
    },
  },
  "label/2XS": {
    value: {
      fontFamily: "label",
      fontSize: "2xs",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.08px",
    },
  },
  "label/2XS/medium": {
    value: {
      fontFamily: "label",
      fontSize: "2xs",
      fontWeight: "500",
      lineHeight: "150%",
      letterSpacing: "0.08px",
    },
  },
  "mono/XS": {
    value: {
      fontFamily: "mono",
      fontSize: "xs",
      fontWeight: "400",
      lineHeight: "150%",
    },
  },
  // Large readouts, such as the frame rate in the performance popover.
  "mono/3XL/semibold": {
    value: {
      fontFamily: "mono",
      fontSize: "3xl",
      fontWeight: "600",
      lineHeight: "100%",
    },
  },
  "mono/S": {
    value: {
      fontFamily: "mono",
      fontSize: "sm",
      fontWeight: "400",
      lineHeight: "160%",
    },
  },
  "paragraph/S/regular": {
    value: {
      fontFamily: "body",
      fontSize: "sm",
      fontWeight: "400",
      lineHeight: "135%",
      letterSpacing: "0.12px",
    },
  },
  "paragraph/M/regular": {
    value: {
      fontFamily: "body",
      fontSize: "md",
      fontWeight: "400",
      lineHeight: "171%",
      letterSpacing: "0.14px",
    },
  },
  "paragraph/M/medium": {
    value: {
      fontFamily: "body",
      fontSize: "md",
      fontWeight: "500",
      lineHeight: "171%",
      letterSpacing: "0.14px",
    },
  },
  "paragraph/L/regular": {
    value: {
      fontFamily: "body",
      fontSize: "lg",
      fontWeight: "400",
      lineHeight: "150%",
      letterSpacing: "0.14px",
    },
  },
  "paragraph/L/medium": {
    value: {
      fontFamily: "body",
      fontSize: "lg",
      fontWeight: "500",
      lineHeight: "150%",
      letterSpacing: "0.14px",
    },
  },
  "paragraph/XL/regular": {
    value: {
      fontFamily: "body",
      fontWeight: "400",
      lineHeight: "150%",
      fontSize: ["xl", "2xl"],
      color: "fg",
      letterSpacing: "0.14px",
    },
  },
  "paragraph/XL/medium": {
    value: {
      fontFamily: "body",
      fontWeight: "500",
      lineHeight: "150%",
      fontSize: ["xl", "2xl"],
      color: "fg",
      letterSpacing: "0.14px",
    },
  },
} satisfies Parameters<typeof defineTextStyles>[0]);
