import { defineSlotRecipe } from "@chakra-ui/react";

export const chatWorkspaceBackground = "var(--chakra-colors-vscode-sideBar-background, var(--chakra-colors-bg-subtle))";

export const chatComposerRecipe = defineSlotRecipe({
  className: "ps-chat-composer",
  slots: ["root", "input", "controls", "workspace"],
  base: {
    // The composer measures its own width, so narrow panels compact it even in a wide window.
    // That containment hides its contents' width, so it states the width it wants beside a transcript.
    root: { p: "0", gap: "0", containerType: "inline-size", containIntrinsicInlineSize: "{sizes.chat-content}" },
    input: {
      position: "relative",
      width: "full",
      padding: "xs",
      bg: "bg",
      borderRadius: "xs",
      transition: "background-color 0.2s ease-in-out",
      // Without a workspace box around it, the input itself lights up when focused.
      _focusWithin: { bg: "color-mix(in srgb, var(--chakra-colors-bg), var(--chakra-colors-fg) 2%)" },
    },
    // Model and harness settings sit in the row under the message, after the attachment button; when they no longer
    // fit, they move behind one button. Hosts render them with different menus, so the composer drops their chevrons
    // here rather than in each control.
    controls: {
      display: "flex",
      flex: "1",
      minW: "0",
      justifyContent: "flex-start",
      alignItems: "center",
      gap: "2xs",
      "& button > svg.lucide-chevron-down": { display: "none" },
    },
    workspace: {
      display: "flex",
      flexDirection: "column",
      gap: "0",
      mx: "xs",
      mb: "xs",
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
          "--composer-workspace-bg": chatWorkspaceBackground,
          padding: "2xs",
          // Match the panels around the chat; the input inside keeps a smaller radius to follow the curve.
          borderRadius: "sm",
          bg: "var(--composer-workspace-bg)",
          // Narrow panels give the space around the box to the box itself.
          "@container (max-width: 30rem)": {
            mx: "0",
            mb: "0",
            borderRadius: "0",
            "& .ps-chat-composer__input": { borderRadius: "0" },
          },
          // Typing in the input lights up the whole workspace box instead of the input itself.
          "&:has(.ps-chat-composer__input:focus-within)": {
            bg: "color-mix(in srgb, var(--composer-workspace-bg), var(--chakra-colors-fg) 3%)",
          },
          "& .ps-chat-composer__input:focus-within": { bg: "bg" },
        },
      },
      false: {},
    },
  },
});
