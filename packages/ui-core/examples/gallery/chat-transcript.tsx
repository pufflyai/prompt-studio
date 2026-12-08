import type { ChatMessage } from "@pstdio/ui-core/components";

export const fixtureFiles = ["documentation/release-notes.md", "packages/ui-core/src/theme.ts"];

export const conversation: ChatMessage[] = [
  { kind: "user", text: "Review the release note and call out any package risks.", files: [fixtureFiles[0]] },
  {
    kind: "assistant",
    text: "I’ll check the theme mapping and look for keyboard regressions in the interactive controls.",
  },
  {
    kind: "tool",
    name: "preview-check",
    output: "✓ Theme variables resolved\n✓ Keyboard focus visible\n✓ Collection filters and view selection respond",
  },
  {
    kind: "assistant",
    text: "**Two checks before publishing**\n\n1. Confirm custom themes preserve foreground contrast.\n2. Verify keyboard focus in menus and dialogs.",
  },
  { kind: "user", text: "Add the notes to the package handoff." },
  { kind: "assistant", text: "Done. The handoff includes both checks, and the workspace changes are ready to review." },
];
