---
title: "Prompt Studio 0.50"
description: "Pin conversations, draft while messages send, ask an agent about selected text, and check quotas from the status bar."
published: 2026-12-01T07:05:45Z
author: aurelien-franky
category: release
image:
  light: ./images/blog-prompt-studio-0-50-light.png
  dark: ./images/blog-prompt-studio-0-50.png
---

Prompt Studio 0.50 lets you pin conversations, draft while a message sends, and ask an agent about a passage. You can also check your remaining agent allowance in the status bar and connect extensions with browser sign-in.

## Keep conversations moving

Drag a conversation into **Pinned** in the Sessions sidebar to keep it handy. After you send a message in an open conversation, you can start writing the next one immediately. [Pin conversations](https://github.com/pufflyai/prompt-studio/pull/2612), [draft while sending](https://github.com/pufflyai/prompt-studio/pull/2642).

![Dragging the release checklist conversation into Pinned and drafting a follow-up while a message sends](../../../../../documentation/images/prompt-studio-0-50-conversations-light.gif)

![Dragging the release checklist conversation into Pinned and drafting a follow-up while a message sends](../../../../../documentation/images/prompt-studio-0-50-conversations-dark.gif)

The clip uses a demo agent and a sample release checklist.

## Ask an agent about a passage

Select text in a Markdown editor and choose **Ask agent**. Sessions opens a fresh draft in Side with the selected passage already included, so you can add a question before sending. In a Project Planner ticket, choose **Comment** to start an Activity discussion tied to the selection. [Selection actions](https://github.com/pufflyai/prompt-studio/pull/2487).

![Selecting a line from a checkout ticket and adding a question to the new draft in Side](../../../../../documentation/images/prompt-studio-0-50-passage-light.gif)

![Selecting a line from a checkout ticket and adding a question to the new draft in Side](../../../../../documentation/images/prompt-studio-0-50-passage-dark.gif)

Quote the retry rule from the ticket and ask what the customer should see.

## Check agent quotas

Enable **Agent Quotas** from the extension catalog to see remaining allowance in the status bar for agents that report usage. Open the widget for reset times, or choose **Detailed view** to see how quickly you’ve been using your allowance and how long it’s projected to last. With 0.50.1, the widget follows the active session’s agent. [Agent Quotas](https://github.com/pufflyai/prompt-studio/pull/2571), [session-aware quota view](https://github.com/pufflyai/prompt-studio/pull/2674).

![Expanding Agent Quotas to compare agents and opening the usage forecast for Codex](../../../../../documentation/images/prompt-studio-0-50-quotas-light.gif)

![Expanding Agent Quotas to compare agents and opening the usage forecast for Codex](../../../../../documentation/images/prompt-studio-0-50-quotas-dark.gif)

Use **Show all** to compare agents, then open a usage forecast. The clip uses sample quota readings.

## Connect an extension by signing in

In **Project Settings → Extensions**, select an extension that supports browser sign-in and choose **Connect** in its **Connections** section. You can reconnect or disconnect from the same place. An extension’s scheduled commands can use the authorized REST or MCP connection on the host where you signed in. [OAuth settings](https://github.com/pufflyai/prompt-studio/pull/2576), [connection guide](https://github.com/pufflyai/prompt-studio/blob/d075131765153e7ede6fd0bb956a0be1038a6a8a/documentation/references/extensions/0003-command-and-process-api.md#browser-sign-in-for-oauth).

Add a connection to an extension’s `connections` array to give its commands access to a specific MCP tool after sign-in.

```ts
import {
  defineConnection,
} from "@pstdio/sdk/extensions";

const endpoint =
  "https://crm.example.com/mcp";

const crm = defineConnection({
  id: "crm",
  label: "CRM",
  transport: "mcp",
  auth: {
    type: "oauth",
    resourceUrl: endpoint,
  },
  allowedTools: ["read_accounts"],
});
```

## Other improvements

- Reopen saved conversations even when the agent CLI is unavailable. [Saved conversations](https://github.com/pufflyai/prompt-studio/pull/2580).
- Start typing as soon as a new Markdown note opens, toggle a focused checkbox with Enter, and keep unsaved edits if the editor reconnects. [Editor focus](https://github.com/pufflyai/prompt-studio/pull/2554), [checkboxes](https://github.com/pufflyai/prompt-studio/pull/2640), [editor reconnect](https://github.com/pufflyai/prompt-studio/pull/2648).
- Extension panels can start loading sooner. Project Planner opens large Timelines faster and shows ticket moves as soon as you drop them. [Panel loading](https://github.com/pufflyai/prompt-studio/pull/2527), [Timeline](https://github.com/pufflyai/prompt-studio/pull/2563).
- Open UI Canvas designs as standalone pages and keep the live viewer when switching designs. [UI Canvas](https://github.com/pufflyai/prompt-studio/pull/2641).
- In 0.50.1, Cloud projects keep conversations readable during sync, and the Cloud status popover shows overall progress and individual transfers in one list. [Cloud sync](https://github.com/pufflyai/prompt-studio/pull/2669).
- Retry installing an extension folder after fixing its files. On Windows, extension backends run without opening console windows. [Retry installation](https://github.com/pufflyai/prompt-studio/pull/2557), [Windows consoles](https://github.com/pufflyai/prompt-studio/pull/2658).
- Local projects with unsent edits upgrade to the 0.49 storage format faster. Older projects can also reopen and save edits when their extension records diverged. [Upgrade speed](https://github.com/pufflyai/prompt-studio/pull/2595), [older project recovery](https://github.com/pufflyai/prompt-studio/pull/2637).

## Release sources

See the release notes and downloads for [0.50.0](https://github.com/pufflyai/prompt-studio/releases/tag/pstdio%400.50.0) and [0.50.1](https://github.com/pufflyai/prompt-studio/releases/tag/pstdio%400.50.1), the [source at the 0.50.0 tag](https://github.com/pufflyai/prompt-studio/tree/pstdio%400.50.0), and the [core changelog](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.50.0/packages/pstdio/CHANGELOG.md#0500) and [SDK changelog](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.50.0/packages/sdk/CHANGELOG.md#0500).
