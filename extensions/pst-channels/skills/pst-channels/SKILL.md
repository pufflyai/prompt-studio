---
name: pst-channels
description: Attach screenshots to Slack answers, configure a Slack connection and named destinations in Prompt Studio and inspect delivery receipts when Channels is installed.
---

Install and enable both Channels and Slack for Channels. Reconnect with the same Slack workspace and app after upgrading from the combined extension. Use qualified Channels commands on the device assigned to the connection. Project sync does not control Slack.

- Check `pst pstdio.channels status` for connection health, `defaultReplies` (the default destination only) and `supervisorAlerts`. Test each source with a mention from an allowed account.
- List configured aliases with `pst pstdio.channels destinations list`. An alias identifies a Slack channel or DM.
- Inspect delivery state with `pst pstdio.channels deliveries list` and `pst pstdio.channels deliveries show --id <delivery-id>`.
- Before connecting, grant the bot `chat:write`, `files:read` and `files:write`. For replies, enable Socket Mode and event subscriptions, grant the app token `connections:write`, and grant the bot `users:read` and the read scope for each conversation type. Use the same Slack app for both tokens.
- In **Settings → Channels → Slack**, have the owner enter the bot token and the app token for incoming messages. Connect, save and verify the workspace. Disconnect before replacing or removing credentials. To forget a token, choose **Remove** beside the field and save. Keep tokens out of chat and commands.
- For 👀 acknowledgements on accepted incoming messages, grant the Slack bot `reactions:write`. Reauthorize existing Slack apps after adding this scope.
- Invite the app to each intended channel. Check Slack subscriptions for `app_mention` and the relevant message events. Click **+** beside **Sources** for each channel link or ID. Expand a channel to edit it inline or use the trash button (**Remove source**) to stop incoming requests.
- **Allowed users** takes Slack profile links or member IDs. Blank allows everyone in the channel. Keep existing restrictions unless the owner explicitly approves broader access. New sources default to **Mentions and follow-ups**. Keep the saved **Respond to** choice when editing a source unless the owner asks to change it.
- Each source has one **Target**. Choose **New session** and a model for one session per thread, an existing local session for shared context across threads, or an enabled Supervisor. Save the source to use Supervisor’s instructions and project memory in that channel.
- To ask a question or share an urgent update during a Slack or Supervisor request, use `pst pstdio.channels post --message '…'`. The default is the originating thread or the matching Supervisor source channel. Only use `--target <alias>` for saved destinations the owner approved in **Edit source → Post targets**. Reuse `--key` on retries.
- From the active Slack request, normally let the final answer post to the thread. To replace it, use `pst pstdio.channels reply --message '…'` once before completion. Replies go to the original audience and remain subject to access checks.
- Use **Change Slack destination** and **Resolve uncertain delivery** in the command palette.
- Supervisor routine alerts go to the default Slack source targeting that Supervisor, or its only matching source. Without a clear destination, alerts stay in Activity.
- To continue an alert in the routine’s session, configure that channel as a Supervisor source before sending the alert. **Mentions and follow-ups** accepts ordinary replies. **Mentions only** requires a mention. A send-only destination cannot receive replies.
- Only Supervisor routines can automate posts to a Supervisor channel. If alerts are off, have the owner edit and save the Supervisor source again. Record failures in Activity. Never delegate a replacement post.
- From a verified project task, send to another saved destination with `pst pstdio.channels send --destination <alias> --message <text>`. Keep the same delivery key when retrying. Never put tokens in command arguments.
- To include screenshots or other requested files, run `pst pstdio.channels reply --files '["shots/before.png","shots/after.png"]'` once in the active Slack request and then write the final answer normally. Use only workspace-relative paths you have checked for the original audience. Choose up to 10 nonempty files and 10 MiB total. For files over 1 MiB, use a folder with at most 500 entries so the workspace can report their size. You can include `--message` in the same command to replace the answer. Files appear on the first part of the answer, even for long answers. File replies on streaming sources use multiple messages. Never publish temporary URLs or send a separate update for the images.
- Members can share files in an accepted Slack thread. The bot needs `files:read` to receive files and `files:write` to attach them. Add both under **OAuth & Permissions → Bot Token Scopes** and reinstall the existing app. If Slack issues a new bot token, choose **Edit connection** in Slack settings, enter the new token and save. Slack reconnects on save. Supported Slack-hosted files up to 25 MB each, and at most 10 files or 50 MB per message, are attached to the same request. The request names any file left out, and Conversations shows a problem for it. Files stored outside Slack are not downloaded.
- For an uncertain receipt, inspect Slack before recording the result. Confirm the exact message timestamp when found, or abandon the receipt. An unexpected response can follow a successful post.
- Every Slack thread first gets the agent's plan as an early reply. The final answer follows as a new reply. If the run stops after its plan, a reply says so; if Slack refuses that note, the conversation shows a problem saying the plan was not finished, so someone can tell the thread.

## Slack message limits

- Keep each outgoing Slack message within 3,000 characters. Both `pst pstdio.channels send --message` and `pst pstdio.channels reply --message` reject longer text.
- Keep each mid-run post within 3,000 characters. Omit the post when no update is needed.
- For automatic replies, check the saved reply format. **One final message** allows up to 3,000 characters. **Multiple messages** allows up to 23,200 characters total, split into up to eight segments. **Slack streaming** allows up to 12,000 characters.
- For longer incoming requests, ask the sender to split the request into messages of up to 12,000 characters each.
