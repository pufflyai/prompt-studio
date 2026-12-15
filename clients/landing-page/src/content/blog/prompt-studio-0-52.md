---
title: "Prompt Studio 0.52"
description: "Ask Supervisor about your project in a Slack thread, and let its project check raise the next decision in Slack. Supervisor keeps project memory and checks on work every two hours."
published: 2026-12-15T04:10:56Z
author: aurelien-franky
category: release
image:
  light: ./images/blog-prompt-studio-0-52-light.png
  dark: ./images/blog-prompt-studio-0-52.png
---

In Prompt Studio 0.52, the **Supervisor** and **Channels** extensions bring your project’s agent into Slack. Ask Supervisor questions in a thread, and let its project check flag the next decision for your team.

## Ask Supervisor in Slack

Ask Supervisor about your project in Slack. It answers from the facts and decisions saved in its memory, so your team doesn’t have to open Prompt Studio to get them.

![A Slack thread in #box-office where Supervisor explains that 168 of Juniper Hall’s 180 seats are on sale, then answers 174 when a teammate asks about releasing six guest seats](../../../../../documentation/images/prompt-studio-0-52-slack-thread-light.gif)

![A Slack thread in #box-office where Supervisor explains that 168 of Juniper Hall’s 180 seats are on sale, then answers 174 when a teammate asks about releasing six guest seats](../../../../../documentation/images/prompt-studio-0-52-slack-thread-dark.gif)

Mention Supervisor once, and later replies from allowed teammates in that thread reach the same session. The clips use a sample Slack workspace.

## Let Supervisor raise the next decision

Supervisor’s scheduled project check can post in Slack when something needs a decision. Your team sees it where they already talk, instead of finding it later in **Activity**.

![Supervisor posting a project check alert in #box-office about the ticket page listing all 180 seats, and a teammate telling Supervisor in the thread to keep sales capped at 168](../../../../../documentation/images/prompt-studio-0-52-slack-alert-light.gif)

![Supervisor posting a project check alert in #box-office about the ticket page listing all 180 seats, and a teammate telling Supervisor in the thread to keep sales capped at 168](../../../../../documentation/images/prompt-studio-0-52-slack-alert-dark.gif)

Alerts need their own approval. Each approved check sends at most one Slack message, and the full result stays in **Activity**.

## How it works

Supervisor keeps instructions and project memory across new sessions. Install it in a local project you own, choose **Set up Supervisor**, and select Codex or OpenCode.

Use **Instructions** to say how Supervisor should work, such as “During project checks, compare the ticket page with the seat limits in memory.” Use **Memories** to save facts such as “Juniper Hall seats 180” and “Hold 12 seats for guests.”

Learning is off by default: turn on **Review completed tasks** in **Learning settings**, then approve or reject each suggested change in **Review proposals**.

New Supervisors start with **Check project status**, which looks for work it can move forward every two hours. Choose **Add routine** in **Routines** to add a daily task, such as checking the ticket page at 9 am.

**Activity** is where you talk to Supervisor in Prompt Studio. Reply under any result to continue that conversation, or send a message from the bottom composer to start a new one.

Activity also lists the next three scheduled runs. Choose **Cancel this run** to skip one, **Open in Sessions** to read a full session, or the switch below the composer to turn Supervisor off.

## Connect Slack

Install Channels and connect your Slack workspace in **Settings → Channels**. Then approve the destination in **Supervisor → Instructions → Channels**, because everyone who can read the thread sees Supervisor’s replies.

Copy the **Supervisor ID**, run **Open Slack tools** from the command palette, and add a binding in **Bindings** with that ID, the channel, and the Slack members allowed to talk to Supervisor.

To send alerts, approve the project check in **Open Slack tools → Authorization → Configure Supervisor alerts**, and approve it again after you edit, pause or resume the routine.

Read the [Channels README](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-channels/README.md#accept-slack-threads) for the Slack app setup and the [Supervisor README](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-agents/README.md) for memory and routines.

## Send Supervisor a task from the CLI

Scripts and other agents can hand work to Supervisor with `pst`. Each task starts a session with Supervisor’s approved instructions and memory, and sending the same key and task again checks the earlier request instead of starting a new one.

```sh
pst pstdio.agents wake \
  --agent-id project-agent \
  --key sales-summary-1 \
  --prompt "Summarize today's sales."
pst pstdio.agents runs list \
  --agent-id project-agent
pst pstdio.agents memory read \
  --agent-id project-agent
```

`runs list` shows each run’s status and session, and `memory read` prints the saved project memory.

## Other improvements

- Press **Command+Enter** on Mac or **Ctrl+Enter** on Windows and Linux to send a follow-up while a supported agent is working.
- Reply to individual review findings in **Activity** and resolve each discussion separately.
- Drag inward from a closed panel’s edge to reopen and resize it.
- Install an extension from a folder or link a shared folder to receive updates.

## Release sources

[Download Prompt Studio 0.52.0 and read the full release notes](https://github.com/pufflyai/prompt-studio/releases/tag/pstdio%400.52.0). See the [Supervisor](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-agents/CHANGELOG.md#022) and [Channels](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-channels/CHANGELOG.md#022) changelogs.
