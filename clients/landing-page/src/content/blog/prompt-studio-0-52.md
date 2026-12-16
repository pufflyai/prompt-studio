---
title: "Prompt Studio 0.52"
description: "Ask Supervisor about your project in a Slack thread. New Supervisors check the project every two hours, track work in tickets and start agents on it."
published: 2026-12-15T04:10:56Z
author: aurelien-franky
category: release
image:
  light: ./images/blog-prompt-studio-0-52-light.png
  dark: ./images/blog-prompt-studio-0-52.png
---

In Prompt Studio 0.52, the **Supervisor** and **Channels** extensions bring your project’s agent into Slack. Ask Supervisor questions in a Slack thread, and let it keep tickets, agent sessions and pull requests moving.

## Ask Supervisor in Slack

Ask Supervisor about your project in Slack. It answers from the facts and decisions saved in its memory, so your team doesn’t have to open Prompt Studio to get them.

![A Slack thread in #box-office where Supervisor explains that 168 of Juniper Hall’s 180 seats are on sale, then answers 174 when a teammate asks about releasing six guest seats](../../../../../documentation/images/prompt-studio-0-52-slack-thread-light.gif)

![A Slack thread in #box-office where Supervisor explains that 168 of Juniper Hall’s 180 seats are on sale, then answers 174 when a teammate asks about releasing six guest seats](../../../../../documentation/images/prompt-studio-0-52-slack-thread-dark.gif)

Mention Supervisor once, and later replies from allowed teammates in that thread reach the same session. The clip uses a sample Slack workspace.

## How it works

Chat with Supervisor in Prompt Studio, in Slack or from `pst`, or let its routines check the project. It tracks the work in tickets and hands it to agents.

![Supervisor’s chat in Prompt Studio, Slack threads, the pst CLI and routines reach Supervisor, which starts with approved instructions and project memory. It creates and updates tickets, starts agents on ready tickets, resumes or replaces stalled work, diagnoses failing checks, proposes memory changes you approve, and posts updates in Prompt Studio and Slack threads](../../../../../documentation/images/prompt-studio-0-52-supervisor-light.svg)

![Supervisor’s chat in Prompt Studio, Slack threads, the pst CLI and routines reach Supervisor, which starts with approved instructions and project memory. It creates and updates tickets, starts agents on ready tickets, resumes or replaces stalled work, diagnoses failing checks, proposes memory changes you approve, and posts updates in Prompt Studio and Slack threads](../../../../../documentation/images/prompt-studio-0-52-supervisor-dark.svg)

Supervisor learns from completed tasks by proposing memory changes, and you approve each one.

## Connect Slack

Install the Supervisor and Channels extensions, connect your Slack workspace, and choose which channels and teammates can talk to Supervisor. Slack is the first channel, and more are coming soon.

The [Channels README](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-channels/README.md#accept-slack-threads) walks through the setup.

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
- Reply to individual review findings on a ticket and resolve each discussion separately.
- Drag inward from a closed panel’s edge to reopen and resize it.
- Install an extension from a folder or link a shared folder to receive updates.

## Release sources

[Download Prompt Studio 0.52.0 and read the full release notes](https://github.com/pufflyai/prompt-studio/releases/tag/pstdio%400.52.0). See the [Supervisor](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-agents/CHANGELOG.md#022) and [Channels](https://github.com/pufflyai/prompt-studio/blob/pstdio%400.52.0/extensions/pst-channels/CHANGELOG.md#022) changelogs.
