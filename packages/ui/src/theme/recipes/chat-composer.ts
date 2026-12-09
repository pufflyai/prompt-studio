import { defineSlotRecipe } from "@chakra-ui/react";

export const chatComposerRecipe = defineSlotRecipe({
  className: "ps-chat-composer",
  slots: ["root", "input", "controls", "workspace"],
  base: {
    // The composer measures its own width, so narrow panels compact it even in a wide window.
    root: { px: "xs", pb: "xs", pt: "0", gap: "0", containerType: "inline-size" },
    input: {
      position: "relative",
      width: "full",
      padding: "xs",
      bg: "bg",
      borderRadius: "xs",
    },
    // Model and harness settings sit in the row under the message, after the attachment button. Hosts render them
    // with different menus, so the composer drops their chevrons here rather than in each control.
    controls: {
      display: "flex",
      flex: "1",
      minW: "0",
      justifyContent: "flex-start",
      alignItems: "center",
      flexWrap: "wrap",
      gap: "2xs",
      "& button > svg.lucide-chevron-down": { display: "none" },
    },
    workspace: {
      display: "flex",
      flexDirection: "column",
      gap: "0",
      transition: "background-color 0.2s ease-in-out",
    },
  },
  variants: {
    attachedToTop: {
      true: { input: { borderTopRadius: "0" } },
    },
    workspace: {
      true: {
        workspace: {
          "--composer-workspace-bg": "var(--chakra-colors-vscode-sideBar-background, var(--chakra-colors-bg-subtle))",
          padding: "2xs",
          // Match the panels around the chat; the input inside keeps a smaller radius to follow the curve.
          borderRadius: "sm",
          bg: "var(--composer-workspace-bg)",
          // Typing in the input lights up the whole workspace box instead of outlining the input.
          "&:has(.ps-chat-composer__input:focus-within)": {
            bg: "color-mix(in srgb, var(--composer-workspace-bg), var(--chakra-colors-fg) 3%)",
          },
          // In narrow panels the input fills the box sideways and down, taking its rounded corners.
          "@container (max-width: 30rem)": {
            paddingInline: "0",
            paddingBottom: "0",
            "& .ps-chat-composer__input": { borderBottomRadius: "sm" },
          },
        },
      },
      // Without a workspace box the input itself lights up.
      false: {
        workspace: {
          "& .ps-chat-composer__input:focus-within": {
            bg: "color-mix(in srgb, var(--chakra-colors-bg), var(--chakra-colors-fg) 2%)",
          },
        },
      },
    },
  },
});
