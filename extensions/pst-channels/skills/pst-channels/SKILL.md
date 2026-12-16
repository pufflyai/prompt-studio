---
name: pst-channels
description: Configure a Slack connection and named destinations in Prompt Studio and inspect delivery receipts when Channels is installed.
---

Use qualified Channels commands in the linked local project.

- Check `pst pstdio.channels status` for connection health, `defaultReplies` (the default destination only) and `supervisorAlerts`. Test each source with a mention from an allowed account.
- List configured aliases with `pst pstdio.channels destinations list`. An alias identifies a Slack channel or DM.
- Inspect delivery state with `pst pstdio.channels deliveries list` and `pst pstdio.channels deliveries show --id <delivery-id>`.
- Before connecting, grant the bot `chat:write`. For replies, enable Socket Mode and event subscriptions, grant the app token `connections:write`, and grant the bot `users:read` and the read scope for each conversation type. Use the same Slack app for both tokens.
- In **Settings → Channels → Slack**, have the owner enter the bot token and the app token for incoming messages. Connect, save and verify the workspace. Disconnect before replacing credentials. Keep tokens out of chat and commands.
- For 👀 acknowledgements on accepted incoming messages, grant the Slack bot `reactions:write`. Reauthorize existing Slack apps after adding this scope.
- Invite the app to each intended channel. Check Slack subscriptions for `app_mention` and the relevant message events. Choose **Add source** for each channel link or ID. Use **Edit source** to change it or **Remove source** to stop incoming requests.
- **Allowed users** takes Slack profile links or member IDs. Blank allows everyone in the channel. Keep existing restrictions unless the owner explicitly approves broader access. **Respond to** defaults to mentions only.
- Each source has one **Target**. Choose **New session** and a model for one session per thread, an existing local session for shared context across threads, or an enabled Supervisor. Approve Supervisor access in **Supervisor → Instructions → Channels** first. Verify with `pst pstdio.channels bindings list` and `pst pstdio.channels conversations list`.
- From the active Slack request, normally let the final answer post to the thread. To replace it, use `pst pstdio.channels reply --message '…'` once before completion. Replies go to the original audience and remain subject to access checks.
- The owner can use the workbench command palette for **Configure Supervisor alerts**, **Authorize Slack deliveries**, **Revoke Slack authorization**, **Change Slack destination** and **Resolve uncertain delivery**.
- Recurring Supervisor alerts require separate owner approval for the routine revision and destination. In **Supervisor → Routines**, open **Edit** and review the saved prompt. Run **Approve Supervisor alerts in Slack** in the command palette. Match **Saved version**, workspace and channel. For sending only, use **Add Slack destination** first. Renew approval after changing the audience or editing, pausing or resuming the routine. Use **Turn off Supervisor alerts in Slack** to revoke approval.
- Other production sends require a host that verifies the current task and an owner-issued grant for that task and destination. Check `pst pstdio.channels status` for `productionSendsAvailable` and use `pst pstdio.channels send --channel <alias> --message "…"`. Omit the channel for the default destination. The host verifies the request. Supply `--authorization-grant` only if multiple grants apply. Identical sends use the same receipt unless you choose another `--key`. Keep tokens out of command arguments.
- Members can share files in an accepted Slack thread. The bot needs the `files:read` scope. After adding it to an existing app, reinstall the app. If Slack issues a new bot token, turn **Connect to Slack** off and save, enter the new token, then turn **Connect to Slack** on and save. Supported Slack-hosted files up to 25 MB each, and at most 10 files or 50 MB per message, are attached to the same request. The request names any file left out, and Conversations shows a problem for it. Files stored outside Slack are not downloaded.
- For an uncertain receipt, inspect Slack before recording the result. Confirm the exact message timestamp when found, or abandon the receipt. An unexpected response can follow a successful post.
