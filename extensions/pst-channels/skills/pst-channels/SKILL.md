---
name: pst-channels
description: Configure a Slack connection and named destinations in Prompt Studio and inspect delivery receipts when Channels is installed.
---

Use qualified Channels commands in the linked local project.

- Read setup and connection status with `pst pstdio.channels status`.
- List configured aliases with `pst pstdio.channels destinations list`. An alias identifies a Slack channel or DM.
- Inspect delivery state with `pst pstdio.channels deliveries list` and `pst pstdio.channels deliveries show --id <delivery-id>`.
- Open **Settings → Channels → Slack**. Paste a channel link and invite the Slack app. Have the owner enter the bot token and, for incoming messages, the app token in Settings. Save. Disconnect before replacing credentials. Keep tokens out of chat and commands.
- For incoming messages, verify Slack subscribes to `app_mention` and the relevant message events. For Supervisor, approve the audience in **Supervisor → Instructions → Channels**. In Slack settings use **Choose target** for a new session per thread, an existing session sharing context across threads, or an enabled Supervisor. Under **Allow**, paste the owner's Slack profile link or member ID. Only add other people with permission. **Respond to** defaults to mentions only. Confirm the target. Verify with `pst pstdio.channels bindings list` and `pst pstdio.channels conversations list`.
- From the active Slack request, normally let the final answer post to the thread. To replace it, use `pst pstdio.channels reply --message '…'` once before completion. Replies go to the original audience and remain subject to access checks.
- For recurring Supervisor alerts, the owner can approve one routine and destination under **Settings → Channels → Slack → … → Supervisor alerts**. Enter the reviewed routine’s `id@revision`, destination alias and Slack workspace ID/channel ID (for example `T123/C123`). Supervisor chooses which runs need a message. Reapprove after editing, pausing or resuming the routine. Leave the destination empty to disable delivery.
- Other production sends require a host that verifies the current task and an owner-issued grant for that task and destination. Check `pst pstdio.channels status` for `productionSendsAvailable` and use `pst pstdio.channels send --channel <alias> --message "…"`. Omit the channel for the default destination. The host verifies the request. Supply `--authorization-grant` only if multiple grants apply. Identical sends use the same receipt unless you choose another `--key`. Keep tokens out of command arguments.
- For an uncertain receipt, inspect Slack before recording the result. Confirm the exact message timestamp when found, or abandon the receipt. An unexpected response can follow a successful post.
