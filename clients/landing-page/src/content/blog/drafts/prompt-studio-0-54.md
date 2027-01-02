---
title: "Prompt Studio 0.54"
description: "Keep a panel open as you change pages, bring in a conversation from your agent, and give an article the same menu wherever it appears."
author: aurelien-franky
category: release
---

Prompt Studio 0.54 keeps your side panels open as you move between pages. You can also pick up a conversation you started in another tool and quote the exact lines you want the agent to revisit.

## Keep a reference beside your work

Open a ticket from the **Project Planner** board and pin its tab in the side panel. You can now browse files without losing the ticket. To give it the full page, open the tab menu and choose **Move to Main**.

The main area shows one page at a time. Tabs stay in the side and bottom panels. **The upgrade drops the old list of open tabs in Main**, so bookmark any pages you want to return to.

Boards, tables and lists also leave more room for the work itself. Search, filters and page actions share a single row.

![A reading list with search, filters and Add article above the table and a Sites panel on the right](../../../../../../documentation/images/compose-a-view.png)

In this reading list, you can check how many articles came from each site while you choose what to read next.

## Continue a conversation from another tool

Say you started tracking down a failing build in Claude Code. You can bring the conversation into Prompt Studio and ask Claude to try the fix it suggested, without copying over the build log.

Finish the current turn in Claude Code. In **Settings → Extensions**, open **Claude Code → Import sessions**. Choose the original workspace, then select the conversation by title or paste its full session ID.

Click **Import selected**. Importing one conversation opens it immediately. Your next message continues the original conversation, so send replies from one tool at a time.

Select a few lines of the agent’s reply and choose **Quote**. The excerpt appears in the chat input, where you can add a question like “Would this fix also work on Windows?”

## Give an article the same menu everywhere

With extension API 0.7, you can put **Mark as read** on the article itself. The command appears wherever your extension shows the article’s menu and disappears once you’ve read it.

![The menu for Bun SQLite in the reading list offers Mark as read](../../../../../../documentation/images/compose-a-view-row-action.png)

The reading list attaches its existing `markRead` command to the article and checks the `read` value on each row’s resource.

```ts
const articleKind =
  defineResourceKind({
    id: "article",
    label: "Article",
    actions: [
      {
        command: markRead.ref,
        icon: "check",
        when: {
          metadata: { read: false },
        },
      },
    ],
  });
```

The [reading list tutorial](https://github.com/pufflyai/prompt-studio/blob/88fa582ea3b413a41b28157c148e82ebc19c9b99/documentation/guides/extensions/0013-compose-a-view.md) shows how to combine a table, a button and a side panel in one composed view.

## Before you upgrade a third-party extension

**Check for a compatible release before uninstalling an extension.** An installed copy can keep working even if you can’t download it again on 0.54.

- **Already installed or working from a local folder?** Extensions that support the 0.53 host API (`0.6.7`) can still load with their existing manifests and data. An explicit requirement for a newer 0.7 version still applies.
- **Installing or updating through PSX?** The registry looks for a release that declares support for `0.7.0`. A release that only targets `^0.6.7` won’t appear as a compatible download.
- **Maintaining an extension?** Test the commands and views you use before publishing for `^0.7.0`. The host can load an older extension even if one of its commands calls a removed API. For webviews that relied on `lastCommand`, use `client.events.subscribe` or `refreshOn` to update other views.

Prompt Studio also removes machine tokens, externally submitted automation runs, the notification inbox and session concurrency limits. The upgrade saves inbox history in `notifications.jsonl` beside the database in the migration exports folder. It discards saved machine credentials.

## Other improvements

- Close one desktop project window and keep the others open.
- While an agent is replying, press **Enter** to steer it when supported. To queue a message instead, press **⌘ Enter** on macOS or **Ctrl Enter** elsewhere.
- Turn on **Suggest replies** in Sessions settings and choose a model. Press **Space** in an empty input to fill in a suggestion, then edit it before sending.
- Play, seek and loop supported MP4 recordings in **Project folder**.
- In **Canvas**, follow a teammate during a live review without changing your saved view.
- Moving from bundled Slack to **Slack for Channels**? [Follow the migration steps](https://github.com/pufflyai/prompt-studio/blob/88fa582ea3b413a41b28157c148e82ebc19c9b99/extensions/pst-channels/README.md#install) to stop the old connection, update Channels in place and reconnect to the same workspace and app in the original project. You’ll need to enter your tokens again.

## Release sources

Read the 0.54 changelogs for [Prompt Studio](https://github.com/pufflyai/prompt-studio/blob/35497a4b4e6228dbac015658acb7152e51de9222/packages/pstdio/CHANGELOG.md#0540), [Desktop](https://github.com/pufflyai/prompt-studio/blob/35497a4b4e6228dbac015658acb7152e51de9222/clients/desktop/CHANGELOG.md#0540), [Canvas](https://github.com/pufflyai/prompt-studio/blob/35497a4b4e6228dbac015658acb7152e51de9222/packages/canvas/CHANGELOG.md#0540), the [UI](https://github.com/pufflyai/prompt-studio/blob/35497a4b4e6228dbac015658acb7152e51de9222/packages/ui/CHANGELOG.md#0540) and the [SDK](https://github.com/pufflyai/prompt-studio/blob/35497a4b4e6228dbac015658acb7152e51de9222/packages/sdk/CHANGELOG.md#0540).
