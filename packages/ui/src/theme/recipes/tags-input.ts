import { defineSlotRecipe } from "@chakra-ui/react";
import { tagsInputAnatomy } from "@chakra-ui/react/anatomy";

/** A field that turns what someone types into bubbles. It looks like the text fields beside it. */
export const tagsInputSlotRecipe = defineSlotRecipe({
  slots: tagsInputAnatomy.keys(),
  base: {
    control: {
      borderRadius: "xs",
      transition: "border-color 0.2s ease-in-out",
      bg: "bg",
      borderWidth: "1px",
      borderColor: "border",
      cursor: "text",
      _hover: { borderColor: "border.accent-light" },
      _focus: { borderColor: "border.accent-light", outline: "none" },
      _focusWithin: { borderColor: "border.accent-light", outline: "none" },
    },
    input: { textStyle: "inherit", _placeholder: { color: "fg.subtle" } },
    itemPreview: {
      borderRadius: "pill",
      bg: "bg.tag",
      color: "fg",
      _highlighted: { bg: "bg.active" },
      "&[data-tag-invalid]": { bg: "bg.error", color: "fg.error" },
    },
    itemDeleteTrigger: { borderRadius: "full", _hover: { bg: "bg.hover" } },
  },
});
