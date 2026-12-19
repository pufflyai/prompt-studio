---
title: "Prompt Studio 0.53"
description: "Organize a board in swimlanes, link tickets and sessions with #, and get a desktop alert when an agent needs you."
author: aurelien-franky
category: release
image:
  light: ../images/blog-prompt-studio-0-53-light.png
  dark: ../images/blog-prompt-studio-0-53.png
---

Prompt Studio 0.53 adds swimlanes to boards and a `#` menu for linking tickets and sessions in chat and Activity. Desktop notifications let you leave a session while an agent works and come back when it needs you.

## Split a board into swimlanes

Keep your status columns and give each value of a single-select field its own row. In **Project Planner**, for example, you can see which guest updates are going out by email and which by text.

![Moving Send a rain delay alert from Backlog in the Email lane to In progress in the SMS lane](../../../../../../documentation/images/prompt-studio-0-53-board-light.gif)

![Moving Send a rain delay alert from Backlog in the Email lane to In progress in the SMS lane](../../../../../../documentation/images/prompt-studio-0-53-board-dark.gif)

One drag changes both the channel and the status. The alert keeps its **High** priority.

Collapse a lane to focus on the other one. In **Display → Swimlanes**, drag the lane names into the order you want and save the view.

## Link a ticket in chat

Type `#` in chat or Activity and search by title or shorthand. Press **Enter** to select a result and keep writing.

![Typing #rain in chat and selecting the ticket Send a rain delay alert to insert the #BH-18 badge](../../../../../../documentation/images/prompt-studio-0-53-chat-light.gif)

![Typing #rain in chat and selecting the ticket Send a rain delay alert to insert the #BH-18 badge](../../../../../../documentation/images/prompt-studio-0-53-chat-dark.gif)

Click **#BH-18** in the draft to check the ticket. Sending the message links the ticket to the conversation.

The reference stays with a saved draft, so you can switch sessions and finish the message later.

## Get desktop notifications

Switch to another task and Prompt Studio will alert you if the agent asks a question, needs approval, finishes or fails. Click the notification to return to the session.

![Notification settings with all four session alerts on, sound off and Notify me set to When not viewing the session](../../../../../../documentation/images/prompt-studio-0-53-alerts-light.svg)

![Notification settings with all four session alerts on, sound off and Notify me set to When not viewing the session](../../../../../../documentation/images/prompt-studio-0-53-alerts-dark.svg)

Alerts start with sound off. In **Settings → Workbench → Notifications**, turn off **Agent finished** and **Agent failed** if you only want to hear about questions and approvals.

## Pass a correction to a running agent

If you’re building an extension, you can send a late change to the agent already drafting the alert. Use the existing session ID and a unique key for the update.

```ts
const { submissions } =
  ctx.sessions
await submissions.submit({
  key: "rain-delay-update-2",
  target: {
    kind: "existing",
    sessionId,
    steer: true,
  },
  prompt: "Doors at 8 PM.",
})
```

With `steer: true`, the correction joins the current request when the agent can take live input. Otherwise, Prompt Studio queues it as a follow-up.

- Extensions can discover and run commands from other enabled extensions that share a typed contract.
- Extension editors can mark tabs with unsaved changes.
- Themes can set text size, line spacing and heading styles in documents.

## Other improvements

- Install an extension from GitHub and review the exact commit and affected projects before replacing a copy. Browse published extensions and updates in **PSX**.
- Open a `pst://` link to another project, then use **Back** to return. The **Channels** extension also turns ticket links in Slack replies into links the desktop app can open.
- Attach JPEGs and text files, including patches, to chat. Click a sent image to preview it.
- Hover over a mark in the chat outline to preview an earlier turn without losing your place.
- Post another Activity comment while the first one saves. If a comment fails, retry it or discard it.
- Find scheduled tasks in **Settings → Project → Automations** and manage credentials in each extension’s settings.
- Press **Alt+Shift+R** to reopen a tab and **Alt+Shift+P** to change panel position.

## Release sources

Read the 0.53 changelogs for [Prompt Studio](https://github.com/pufflyai/prompt-studio/blob/18acf04c06fe0303b90526b3ef91992e347dec1c/packages/pstdio/CHANGELOG.md#0530), [Desktop](https://github.com/pufflyai/prompt-studio/blob/18acf04c06fe0303b90526b3ef91992e347dec1c/clients/desktop/CHANGELOG.md#0530), the [UI](https://github.com/pufflyai/prompt-studio/blob/18acf04c06fe0303b90526b3ef91992e347dec1c/packages/ui/CHANGELOG.md#0530) and the [SDK](https://github.com/pufflyai/prompt-studio/blob/18acf04c06fe0303b90526b3ef91992e347dec1c/packages/sdk/CHANGELOG.md#0530). See the [Channels 0.5.1 changelog](https://github.com/pufflyai/prompt-studio/blob/18acf04c06fe0303b90526b3ef91992e347dec1c/extensions/pst-channels/CHANGELOG.md#051) for Slack links.
