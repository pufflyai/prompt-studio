import type { HTMLChakraProps, RecipeVariantProps } from "@chakra-ui/react";
import { createSlotRecipeContext, defineSlotRecipe } from "@chakra-ui/react";

const recipe = defineSlotRecipe({
  className: "ai-message",
  slots: ["root", "content"],
  base: {
    root: {
      display: "flex",
      width: "full",
      alignItems: "end",
      justifyContent: "end",
      gap: "2xs",
    },
    content: {
      display: "flex",
      flexDirection: "column",
      gap: "sm",
      textStyle: "sm",
      overflow: "hidden",
      borderRadius: "0",
    },
  },
  variants: {
    from: {
      user: {
        root: {
          mb: "md",
          flexDirection: "row",
        },
        content: {
          "--chat-message-bg": "{colors.bg.subtle}",
          bg: "var(--chat-message-bg)",
          gap: "2xs",
          px: "xs",
          py: "xs",
          minWidth: "0",
          maxWidth: "70%",
          borderRadius: "xs",
        },
      },
      assistant: {
        // Text, reasoning and tool parts sit one gap apart, within a message and across messages.
        root: {
          mb: "sm",
          flexDirection: "row",
          justifyContent: "start",
        },
        content: {
          width: "full",
          px: "xs",
          // A tool timeline supplies its own trailing space. Cancel just the following flex gap.
          // A :has() rule targeting all siblings also invalidates unrelated workbench text edits.
          "& > [data-chat-tool-invocations]:not(:last-child)": { mb: "-sm" },
          "& [data-chat-response] [data-lexical-editor] > .rich-text__p:first-child": { mt: "xs!" },
        },
      },
      developer: {
        root: {
          width: "full",
          flexDirection: "row-reverse",
        },
        content: {
          width: "full",
        },
      },
    },
    size: {
      sm: {
        content: { textStyle: "xs" },
      },
      md: {},
      lg: {
        content: { textStyle: "md" },
      },
    },
    // A message that could not be sent is dimmed until it is resent or removed.
    delivery: {
      sent: {},
      pending: {},
      unsent: { content: { opacity: 0.6 } },
    },
    layout: {
      stacked: { root: { flexDirection: "column", gap: "0" } },
    },
    shape: {
      rounded: {},
      pill: {
        content: { rounded: "0" },
      },
      square: {
        content: { rounded: "0" },
      },
    },
  },
  defaultVariants: {
    from: "user",
    size: "md",
    shape: "rounded",
    delivery: "sent",
  },
});

const { withProvider, withContext } = createSlotRecipeContext({ recipe });

type VariantProps = RecipeVariantProps<typeof recipe>;

export interface MessageRootProps extends HTMLChakraProps<"div">, VariantProps {}
export const MessageRoot = withProvider<HTMLDivElement, MessageRootProps>("div", "root");

export interface MessageContentProps extends HTMLChakraProps<"div">, VariantProps {}
export const MessageContent = withContext<HTMLDivElement, MessageContentProps>("div", "content");

export const ChatMessage = {
  Root: MessageRoot,
  Content: MessageContent,
} as const;
