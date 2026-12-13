---
title: "Prompt Studio 0.51"
description: "A smaller update focused on bug fixes in chat, Project Planner, and agent startup on Windows. You can also open projects and tabs in separate windows."
published: 2026-12-08T16:58:48Z
author: aurelien-franky
category: release
image:
  light: ./images/blog-prompt-studio-0-51-light.png
  dark: ./images/blog-prompt-studio-0-51.png
---

Prompt Studio 0.51 is a smaller update focused on bug fixes. You can also open projects and tabs in separate desktop windows, rearrange table columns, and inspect command results in chat.

## Bug fixes

- Reopening a Claude conversation no longer shows the same goal twice.
- **Project Planner** keeps loading tickets even if it can’t confirm an **Archive all** action.
- On Windows, Claude Code, Codex, and OpenCode now start even when Prompt Studio or the extension is installed deep in a folder tree.
- Closing a dialog no longer leaves context menus unresponsive.

## Open a project or tab in its own window

Right-click a tab in Main, Side, or Bottom and choose **Open in new window**. The original tab stays open, so you can keep a ticket on a second screen while you work through the board on the first.

![The Open in new window option in a project tab’s menu](../../../../../documentation/images/prompt-studio-0-51-window-light.svg)

![The Open in new window option in a project tab’s menu](../../../../../documentation/images/prompt-studio-0-51-window-dark.svg)

Choose the same option on a **project tab** to move the whole project with its saved layout. The original project tab closes once the new window is ready.

## Resize and reorder table columns

Drag a divider to resize a column, then drag its header to move it with its new width. To return to the original row order, select the active sort again.

![Widening the Event column and moving Status next to it in a table of upcoming events](../../../../../documentation/images/prompt-studio-0-51-table-light.gif)

![Widening the Event column and moving Status next to it in a table of upcoming events](../../../../../documentation/images/prompt-studio-0-51-table-dark.gif)

Move **Status** next to **Event** to see which events are confirmed.

## Check what an agent ran

Chat shows when your agent is thinking, running a tool, or replying. Expand a command group, then click a command to read its output.

![A chat showing the commands an agent ran to check seat reservations and their test results](../../../../../documentation/images/prompt-studio-0-51-chat-light.svg)

![A chat showing the commands an agent ran to check seat reservations and their test results](../../../../../documentation/images/prompt-studio-0-51-chat-dark.svg)

Here the agent checked both booking and cancellation. You can read the test output alongside its answer.

When you scroll back, a marker shows where new messages arrived. Codex also shows timers and collaboration activity when you reopen a conversation.

## Remove one image from a Planner ticket

This command removes `seats.png` from Project Planner ticket `P-1`. It also deletes any local copy linked to that attachment by `pull-ticket` or `save-ticket`, so the next save won’t attach it again.

```sh
pst pstdio.planner detach-ticket-file \
  --id P-1 --file seats.png
```

## Follow a conversation across turns

With the 0.51 SDK, an extension can keep a transcript open as you send follow-up messages. Pass `follow: true` to receive updates across turns and use the command’s signal to stop listening when it ends.

```ts
import type {
  CommandContext,
  ExtensionSessionStreamEvent as Event,
} from "@pstdio/sdk/extensions";

export function followSession(
  ctx: CommandContext,
  id: string,
  update: (event: Event) => void,
) {
  const options = {
    follow: true,
    signal: ctx.signal,
  };
  return ctx.sessions.stream(
    id, update, options,
  );
}
```

## Other improvements

- **Agent Quotas** refreshes visible readings every minute.
- **Project Planner** shows only the sessions Auto Build started in its activity list. Its slot count still includes manual implementations.
- Workspace merges report the exact commit Git merged, separately from any cleanup or hook failures. Planner uses that revision to avoid marking a newer attempt as done.
- Click a chat link to a file outside your project to reveal it in your system file browser.
- Check an available extension’s **Contributions** without running it. Extension Lab moved from the built-in catalog to the Prompt Studio repository.
- Extension views that stay open when you switch pages can finish loading in the background.

## Release sources

[Download Prompt Studio 0.51.0 and read the full release notes](https://github.com/pufflyai/prompt-studio/releases/tag/pstdio%400.51.0). See the [core](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.51.0/packages/pstdio/CHANGELOG.md#0510), [workbench](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.51.0/packages/pstdio-workbench/CHANGELOG.md#0510), [UI](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.51.0/packages/ui/CHANGELOG.md#0510), [SDK](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.51.0/packages/sdk/CHANGELOG.md#0510), and [Project Planner](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.51.0/extensions/pstdio-planner/CHANGELOG.md#0493) changelogs.
