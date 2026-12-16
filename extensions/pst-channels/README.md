# Channels for Prompt Studio

Channels sets up one Slack connection per local Prompt Studio project on the selected device. It verifies the installed bot against the configured Slack workspace, gives destinations readable aliases, and provides a journal for final-message delivery. An owner can authorize a task to post to one saved destination.

## Install

In a linked local project, install this package with `pst extensions add /absolute/path/to/extensions/pst-channels`. Production sends require a host with verified task authority. The extension pins Chat SDK and its Slack adapter at 4.47.0. It can be installed without Persistent Agents.

## Set up Slack

1. Install a bot for a single Slack workspace. For sends, grant `chat:write` and invite the bot to the intended channel.
2. Open **Settings → Channels** and select **Slack**. Enter the workspace ID beginning with `T`. To set a default destination, add the channel or DM ID beginning with `C`, `G` or `D`. Check who can see that destination.
3. On hosts with credential fields, enter the workspace bot token in **Slack bot token**. To receive messages, also enter the Socket Mode token in **Socket Mode app token**. Choose **Save**. **Connected** means Slack verified the bot and workspace. Check the setup summary for the default channel’s binding and Supervisor alert approval. These are separate permissions.

- To receive mentions, [set up Slack threads](#accept-slack-threads). Test from an allowed Slack account and check **Open Slack tools → Conversations** for the session or a problem.
- To let a routine start a new Slack message, [approve Supervisor alerts](#supervisor-alerts). Approval sends no test post.
- For a manual agent task, [authorize that task](#delivery-and-recovery). A thread binding or a routine approval covers only its own messages.

Prompt Studio stores the tokens in the host’s credential manager (Keychain on macOS) and grants Channels access for this project and source. Blank fields keep existing values. Turn **Enabled** off and save before replacing tokens or changing workspaces. Turn it back on to reconnect. To remove saved credentials, revoke environment access for Channels in Extensions. If the fields are missing, update Prompt Studio or supply `CHANNELS_SLACK_BOT_TOKEN` and `CHANNELS_SLACK_APP_TOKEN` in the Prompt Studio launch environment and allow their names in Extensions.

For additional destinations, task permissions, inbound messages or troubleshooting, run **Open Slack tools** from the command palette. **Conversations** shows which session handles a Slack thread. **Deliveries** shows whether Slack accepted a message and helps you recover an interrupted send.

Slack connections can handle outbound delivery alone or also accept threads through Socket Mode. Stop the connection before changing its Slack workspace or revoking the credentials in Slack. Removing the project extension stops its host-owned gateway. Tokens saved in Settings stay available across verified updates from the same registry in the same folder when the requested names stay the same. Review any changes to those names in **Environment access**. Local edits and changes of origin require a new grant.

```sh
pst pstdio.channels connections create --team-id T123
pst pstdio.channels connections start
pst pstdio.channels status
pst pstdio.channels destinations create --alias project-updates --channel-id C123
pst pstdio.channels destinations list
pst pstdio.channels connections stop
```

All configuration and inspection commands use the `pst pstdio.channels` namespace. Use `--help` for their input and expected revision fields. Pass a list result’s `nextCursor` as `--cursor` to continue browsing.

## Supervisor alerts

1. Save a default channel in **Settings → Channels** or add a destination in **Open Slack tools → Destinations**. Verify who can read the channel.
2. Open **Supervisor → Routines**, choose **Edit** on an enabled routine such as **Check project status**, and review the saved prompt. Note the eight characters beside **Saved version** and close the editor.
3. Run **Approve Supervisor alerts in Slack** from the command palette. Match the version and routine name. Choose the destination, check the workspace and channel IDs, then confirm. If the version changed, review the updated prompt first. This replaces any previous alert approval for the project.
4. Reopen **Settings → Channels** or run `pst pstdio.channels status` to check `supervisorAlerts`. Review again after editing, pausing or resuming the routine or changing its audience. Run **Turn off Supervisor alerts in Slack** to revoke approval.

For a custom routine, ask Supervisor to return only a JSON object such as `{"activity":"Check complete","channel":"Review needed"}`. Use a nonempty Activity summary and a channel message of 1–3,000 characters, or `"channel":null` to stay quiet. A plain text reply stays in Activity.

Supervisor can send one message per run. A routine reply with no channel message stays in Activity. Use **Open Slack tools → Deliveries** to verify Slack accepted a post.

## Delivery and recovery

An unexpected supervisor exit can leave the last connection status visible until the next reconciliation. Prompt Studio cleans up the old gateway, and Channels starts a fresh generation on the assigned device. If a credential or workspace needs attention, fix the setup and choose **Verify and start Slack**.

Open **Slack tools → Authorization** in the authenticated dashboard and choose **Authorize Slack deliveries**. Select a saved destination and an exact task. Dashboard actions use your owner identity. A native agent task requires its session and request IDs. An automation requires the durable run ID and the original command reference. Set an expiry within 24 hours and a quota of 1–50 deliveries. Copy the grant ID from the table. Use **Revoke Slack authorization** to stop future attempts.

From the task you authorized, keep the same delivery key when retrying admission after a lost response. The runtime verifies the task's identity, saves a receipt and quota reservation together, then queues the Slack post. Use **Deliveries** to see whether Slack accepted it. The payload is a file reference. Each delivery keeps the exact team, channel and gateway generation selected at admission.

```sh
pst pstdio.channels send --destination project-updates --authorization-grant GRANT_ID --key summary-2026-12-11 --message 'The review build passed.'
```

Choose the dashboard test command or run `pstdio.channels test` from an authorized task to post the fixed connection-test text with a grant and delivery key. The same grant rules apply to tests and retries.

A lost response after a post is uncertain. Check the original Slack destination before recording a disposition under **Deliveries**. Use **Resolve uncertain delivery** and enter the delivery ID and revision. Confirm the Slack message timestamp if you find the post, or abandon the delivery. There is no automatic resend for uncertain outcomes. A definitive rate limit can become retryable after its provider delay.

The adapter state stores expiry, subscription, lock and queue metadata in local SQLite and keeps serialized values in files under the project's extension directory. Reconnect preserves unexpired entries. The extension has no native Slack analytics, routes, or bot-to-bot dispatch. A test transport verifies the first increment with loopback requests and synthetic tokens.

## Accept Slack threads

Grant the bot the read scope for each conversation type it can reply to. Use `channels:read` for public channels, `groups:read` for private channels, `im:read` for DMs, and `mpim:read` for group DMs. Channels checks the current audience before every thread reply and withholds the reply if Slack reports an external or pending share, or the audience cannot be verified.

1. Enable Socket Mode and event subscriptions in the same Slack app. Give its app-level token the `connections:write` scope. In **Settings → Channels**, turn **Enabled** off and save before changing the token on an existing connection. Enter the token in **Socket Mode app token** and save.
2. Subscribe to `app_mention` and the message events for conversations the bot will handle, such as `message.channels`, `message.groups` or `message.im`. Give the bot the corresponding read scopes and invite it to the authorized channels. Use the same app installation for both tokens.
3. In **Slack tools → Connections**, stop the connection, set the exact Slack App ID through **Configure Slack inbound**, and restart. For Supervisor, save the channel as a destination and approve it in **Supervisor → Instructions → Channels** first. In **Bindings**, choose the exact channel or DM, allowed Slack member IDs, and either an installed harness or the approved Supervisor. Copy **Supervisor ID** from **Supervisor → Instructions → Channels** when binding Supervisor. All members who can see that thread can see the assistant's replies.
4. Mention the bot in a channel message or in an existing thread. Later replies from authorized members in that thread reach the same session without another mention. Channels does not fetch earlier messages. The agent can answer follow-up questions and stay quiet for acknowledgements or conversations between other people. In an allowed DM, a top-level message starts a conversation.

The first accepted message creates a dedicated native session. Replies wait for their own thread's earlier requests and reuse that session after a local restart. Other threads use other sessions. Changing the binding starts a new session generation and preserves the prior session ID for inspection. Disable a binding to stop future execution and replies from its old generation.

### Share files

Members can share files with the agent in an accepted thread, in a message on its own or together with text or a mention. Give the bot the `files:read` scope. For an existing app, add the scope, then reinstall the app to the workspace so Slack grants it. If Slack issues a new bot token, stop the connection in **Settings → Channels** by turning **Enabled** off and saving, enter the new token, then turn **Enabled** on and save. The gateway reads each file from Slack with the bot token and uploads it as a session attachment on the same request. The token and Slack's private file links never leave the gateway.

- Channels attaches Slack-hosted uploads and text snippets in the session attachment formats: PDF, CSV, XLSX, text, Markdown, PNG, SVG and code files.
- A file can be up to 25 MB. A message can attach up to 10 files and 50 MB in total.
- Files stored outside Slack, such as Google Drive links, canvases, lists and deleted files, are not downloaded. Downloads follow no redirects.
- When Slack limits requests, Channels waits as long as Slack asks and tries each file up to five times. A file is left out and named if Slack asks for a pause longer than two minutes or the attempts run out.
- The request names every file the agent did not receive and the reason, and Conversations shows a problem for that request.
- Retries reuse files that were already uploaded. Uploads that never reach a request are removed when it is skipped or fails.

Supervisor bindings need an Agents extension that accepts attachments on `external-start` and `external-continue`. Messages without files work with earlier versions.

Incoming payloads are staged before Slack receives an acknowledgement. Queue pressure leaves the event for Slack to retry. Slack Connect and bot messages are ignored. Assistant replies include the correlated final text, capped at 3,000 characters, and are addressed to the original thread. Session failures, missing final text and uncertain Slack deliveries remain visible in Channels.

## Use Supervisor

Open **Supervisor → Instructions → Channels**. Choose **Allow access** for a configured destination or **Add channel** to enter an exact app, workspace and channel ID. Review the audience before confirming. Each new Slack thread starts with the current Instructions and project memory. Review both before sharing them with everyone who can see that Slack thread. Private user memory is outside this integration.

Copy the **Supervisor ID** displayed in the Channels dialog. In **Slack tools → Bindings**, enter that ID in the binding and leave the harness and model blank. A thread stays on that agent and its dedicated session. Editing Instructions, memory or configuration keeps the approval and binding. New threads use the current Instructions and memory. Replacing or disabling a binding retires its previous generation before publishing the local change. A missing or incompatible Supervisor extension stops the route and shows an unavailable target. Harness-only bindings work with Channels installed by itself.

The version 1 command contract uses the public Supervisor references `external-policy`, `external-fence-binding`, `external-start`, `external-continue`, and `external-receipt`. A project owner approves the target in Supervisor. When the owner changes a Slack binding, a verified Channels job looks up that approval or retires the previous binding. Session operations require the original Channels supervisor automation on the assigned device. Queued thread replies carry the Slack bot identity verified when the event arrived. A different bot cannot resume delivery. Requests pin the approval revision, Slack installation, channel, thread and binding generation. Approval covers that exact Slack channel in its installation and workspace. Slack controls who can see it. Membership or visibility changes within that channel keep the same approval. Messages and attachments added directly to a Slack-linked Prompt Studio session become context for that channel's replies.

## Choose a reply format

- **One final message** sends up to 3,000 characters to the original thread.
- **Multiple messages** sends a longer final reply in bounded segments. Confirmed segments survive a worker restart.
- **Slack streaming** uses Slack’s start, append and stop methods to deliver up to 12,000 characters of the completed request’s final text. Tool output and reasoning stay out of these replies. Use this mode on a Slack installation that supports streaming. If a response is lost, the operation stays uncertain and Channels stops without posting a replacement.

## Verify the package

```sh
bun run --cwd extensions/pst-channels test
bun run --cwd extensions/pst-channels typecheck
pst extensions check ./extensions/pst-channels
```
