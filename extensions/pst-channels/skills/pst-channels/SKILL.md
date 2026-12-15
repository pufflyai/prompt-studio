---
name: pst-channels
description: Configure a Slack connection and named destinations in Prompt Studio and inspect delivery receipts when Channels is installed.
---

Use qualified Channels commands in the linked local project.

- Read setup and connection status with `pst pstdio.channels status`.
- List configured aliases with `pst pstdio.channels destinations list`. An alias identifies a Slack channel or DM.
- Inspect delivery state with `pst pstdio.channels deliveries list` and `pst pstdio.channels deliveries show --id <delivery-id>`.
- With the project selected, choose **Settings → Channels → Slack**, enter the workspace ID and optional default channel ID, then have the owner enter the bot token and, for incoming messages, the Socket Mode token. Save to the host credential manager. If the credential fields are missing, the host needs an update or granted launch environment variables. Use the **…** menu inside Slack for additional destinations, authorizations and delivery recovery. Leave credential fields blank to keep existing values. Stop the connection before changing tokens. Never request tokens in chat.
- For mentions, verify Slack subscribes to `app_mention` and the relevant message events. Save with Slack disabled, configure the app ID under **Socket Mode**, then enable and save. Approve the audience in **Supervisor → Instructions → Channels** before configuring **Thread replies** under Slack with exact member IDs and Supervisor ID. Verify with `pst pstdio.channels bindings list` and `pst pstdio.channels status`. Check `pst pstdio.channels conversations list` for problems.
- For recurring Supervisor alerts, the owner can approve one routine and destination under **Settings → Channels → Slack → Supervisor alerts**. Enter the reviewed routine’s `id@revision`, destination alias and Slack workspace ID/channel ID (for example `T123/C123`). Supervisor chooses which runs need a message. Reapprove after editing, pausing or resuming the routine. Leave the destination empty to disable delivery.
- Other production sends require a host that verifies the current task and an owner-issued grant for that task and destination. Check `pst pstdio.channels status` for `productionSendsAvailable` and use the exact grant ID with `pst pstdio.channels send`. Keep the same delivery key when retrying admission after a lost response. Keep tokens out of command arguments.
- For an uncertain receipt, inspect Slack before recording the result. Confirm the exact message timestamp when found, or abandon the receipt. An unexpected response can follow a successful post.
