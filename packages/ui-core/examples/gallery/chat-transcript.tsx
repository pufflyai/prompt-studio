import type { ChatMessage } from "@pstdio/ui-core/components";

export const fixtureFiles = ["documentation/release-notes.md", "packages/ui-core/src/theme.ts"];

const releasePrompt = `Review the release note and call out any package risks.

Check the dashboard in the light and dark themes. Start with keyboard navigation through the project navigator, the files panel, and the conversation.

Compare the completed review with the release checklist. Include any controls that need clearer labels and anything that might prevent someone from completing the handoff.`;

const review = `**Two checks before publishing**

1. Confirm custom themes preserve foreground contrast.
2. Verify keyboard focus in menus and dialogs.

### Theme contrast

Check muted text and icons in the sidebar, the panel background, and the active navigation item. Open the file selector in both themes and verify the focus ring stays visible while you search and select a document.

### Keyboard navigation

Start in the project navigator and reorder a page with the keyboard. Open an item menu, move a file to another folder, and confirm the focus returns to the same item. Then move to the chat and confirm the outline exposes each prompt and reply.

### Handoff

Record what you checked in the release notes. The dashboard can move forward after both checks are complete.`;

export const conversation = (now: number): ChatMessage[] => [
  { kind: "user", text: releasePrompt, files: [fixtureFiles[0]], createdAt: now - 600_000 },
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
    text: review,
    createdAt: now - 480_000,
  },
  {
    kind: "user",
    text: "Add the notes to the package handoff.",
    sender: { type: "user", id: "alex", name: "Alex Lane" },
    createdAt: now - 120_000,
  },
  {
    kind: "assistant",
    text: "Done. The handoff includes both checks, and the workspace changes are ready to review.",
    sender: { type: "session", id: "accessibility-review", name: "Accessibility review" },
    createdAt: now - 60_000,
  },
];
