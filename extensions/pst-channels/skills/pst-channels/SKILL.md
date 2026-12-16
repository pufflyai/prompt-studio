---
name: pst-channels
description: Configure a Slack connection and named destinations in Prompt Studio and inspect delivery receipts when Channels is installed.
---

Use qualified Channels commands in the linked local project.

- Read setup and connection status with `pst pstdio.channels status`.
- List configured aliases with `pst pstdio.channels destinations list`. An alias identifies a Slack channel or DM.
- Inspect delivery state with `pst pstdio.channels deliveries list` and `pst pstdio.channels deliveries show --id <delivery-id>`.
- With the project selected, choose **Settings → Channels → Slack**, enter the workspace ID and optional default channel ID, then have the owner enter the bot token and, for incoming messages, the Socket Mode token. Save to the host credential manager. If the credential fields are missing, the host needs an update or granted launch environment variables. Use **Open Slack tools** in the command palette for additional destinations, permissions, and troubleshooting. Leave credential fields blank to keep existing values. Stop the connection before changing tokens. Never request tokens in chat.
- A verified connection alone does not route mentions. Check `defaultReplies` for the default channel. For Supervisor, configure inbound, save the destination, approve it in **Supervisor → Instructions → Channels**, then add a binding for the allowed members in **Open Slack tools → Bindings**.
- For recurring alerts, review an enabled routine in **Supervisor → Routines**. The owner runs **Approve Supervisor alerts in Slack** from the command palette and confirms the routine and exact audience. Check `supervisorAlerts` in status. Reapprove after editing, pausing or resuming the routine or changing the destination audience. Use **Turn off Supervisor alerts in Slack** to revoke approval. This permission covers only the selected routine.
- Other production sends require a host that verifies the current task and an owner-issued grant for that task and destination. Check `pst pstdio.channels status` for `productionSendsAvailable` and use the exact grant ID with `pst pstdio.channels send`. Keep the same delivery key when retrying admission after a lost response. Keep tokens out of command arguments.
- Members can share files in an accepted Slack thread. The bot needs the `files:read` scope. After adding it to an existing app, reinstall the app. If Slack issues a new bot token, turn **Enabled** off and save, enter the new token, then turn **Enabled** on and save. Supported Slack-hosted files up to 25 MB each, and at most 10 files or 50 MB per message, are attached to the same request. The request names any file left out, and Conversations shows a problem for it. Files stored outside Slack are not downloaded.
- For an uncertain receipt, inspect Slack before recording the result. Confirm the exact message timestamp when found, or abandon the receipt. An unexpected response can follow a successful post.
