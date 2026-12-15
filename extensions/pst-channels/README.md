# Channels for Prompt Studio

Channels sets up one Slack connection per local Prompt Studio project on the selected device. It verifies the installed bot against the configured Slack workspace, gives destinations readable aliases, and provides a journal for final-message delivery. An owner can authorize a task to post to one saved destination.

## Install

In a linked local project, install this package with `pst extensions add /absolute/path/to/extensions/pst-channels`. Production sends require a host with verified task authority. The extension pins Chat SDK and its Slack adapter at 4.47.0. It can be installed without Persistent Agents.

## Set up Slack

1. Install a bot for a single Slack workspace. For sends, grant `chat:write` and invite the bot to the intended channel.
2. Under **Settings → Channels → Slack**, paste a channel link. Enter the bot token and, for incoming messages, the app token. Choose **Save**. Channels checks the bot's workspace and looks up the app. **Connected** confirms the connection.
3. Choose **Choose target** and select **New session** with a provider for one session per thread, an existing local session, or **Supervisor** when enabled. [Approve Supervisor access](#use-supervisor) first. Everyone in the channel can see replies. An existing session can use its earlier context across threads.
4. Under **Allow**, paste your Slack profile link or member ID for personal access. List additional people with commas. **Respond to** defaults to **Mentions only** on a new target. Pick **Mentions and follow-ups** to continue in a thread without mentioning the bot again. Confirm the target. Leave either optional field blank when editing to keep its current setting.

Choose **Off** to stop incoming messages for the channel. To change channels, turn the target off first. Turn **Connect to Slack** off and save to disconnect or replace credentials. Prompt Studio stores tokens in the host credential manager (Keychain on macOS). Blank fields keep saved values. Revoke the extension’s environment access to remove access. The **…** menu contains additional destinations, authorizations, Supervisor alerts and delivery recovery. For diagnostics use `pst pstdio.channels conversations list` and `pst pstdio.channels deliveries list`.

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

Run `pst pstdio.agents routines list --agent-id project-agent` to find the ID of **Check project status**. Review the prompt and revision with `pst pstdio.agents routines show --routine-id <id>`. In the authenticated workbench, choose **Settings → Channels → Slack → … → Supervisor alerts**. Enter `id@revision` from the reviewed routine, the saved destination alias and Slack workspace ID/channel ID from `pst pstdio.channels destinations list` (for example `T123/C123`). Confirm which audience can receive the messages. Leave the alias empty and confirm to disable delivery.

The selected routine can send one message per run. Supervisor decides when to alert you and what to say. A routine reply with no channel message stays in Activity. Use `pst pstdio.channels deliveries list` to check Slack delivery. Changing the destination audience or editing, pausing or resuming the routine requires fresh approval.

## Delivery and recovery

An unexpected supervisor exit can leave the last connection status visible until the next reconciliation. Prompt Studio cleans up the old gateway, and Channels starts a fresh generation on the assigned device. If a credential or workspace needs attention, correct the values in Settings, enable Slack and save.

Open **Settings → Channels → Slack → …** in the authenticated dashboard and choose **Authorize Slack deliveries**. Select a saved destination and an exact task. Dashboard actions use your owner identity. A native agent task requires its session and request IDs. An automation requires the durable run ID and the original command reference. Set an expiry within 24 hours and a quota of 1–50 deliveries. Channels selects the single matching grant for the verified task and destination. Use `--authorization-grant` if several apply. Use **Revoke Slack authorization** to stop future attempts.

From the task you authorized, keep the same delivery key when retrying admission after a lost response. The runtime verifies the task's identity, saves a receipt and quota reservation together, then queues the Slack post. Use `pst pstdio.channels deliveries list` to see whether Slack accepted it. The payload is a file reference. Each delivery keeps the exact team, channel and gateway generation selected at admission.

```sh
pst pstdio.channels send --channel project-updates --message 'The review build passed.'
```

Omit `--channel` for the default destination. You can also use its Slack name when Slack supplied one, or a saved alias. Identical messages for the same grant and destination reuse a receipt. Specify a distinct `--key` to intentionally repeat a message.

A session answering a Slack request can run `pst pstdio.channels reply --message 'The fix is ready.'` to replace its automatic final reply. This queues one reply for the originating thread. It requires the exact active request and normal final-message delivery. Posting waits for successful completion and renewed access checks.

Run `pst pstdio.channels test` from an authorized task to post the fixed connection-test text with a grant and delivery key. The same grant rules apply to tests and retries.

A lost response after a post is uncertain. Check the original Slack destination before recording a disposition in **Settings → Channels → Slack → …**. Use **Resolve uncertain delivery** and enter the delivery ID and revision. Confirm the Slack message timestamp if you find the post, or abandon the delivery. There is no automatic resend for uncertain outcomes. A definitive rate limit can become retryable after its provider delay.

The adapter state stores expiry, subscription, lock and queue metadata in local SQLite and keeps serialized values in files under the project's extension directory. Reconnect preserves unexpired entries. The extension has no native Slack analytics, routes, or bot-to-bot dispatch. A test transport verifies the first increment with loopback requests and synthetic tokens.

## Accept Slack threads

Grant the bot the read scope for each conversation type it can reply to. Use `channels:read` for public channels, `groups:read` for private channels, `im:read` for DMs, and `mpim:read` for group DMs. Channels checks the current audience before every thread reply and withholds the reply if Slack reports an external or pending share, or the audience cannot be verified.

1. Enable Socket Mode and event subscriptions in the Slack app. Give the app token the `connections:write` scope and the bot `users:read` for app lookup.
2. Subscribe to `app_mention` and the message events for conversations the bot will handle, such as `message.channels`, `message.groups` or `message.im`. Give the bot the corresponding read scopes and invite it to the authorized channels. Use the same app installation for both tokens.
3. [Set up Slack](#set-up-slack) in Settings and mention the bot in the approved channel. In an allowed DM, a top-level message starts a conversation.

Channels keeps a thread’s session across restarts. Earlier Slack history is never fetched. Changing the target retires the old route. To inspect a prior session, use `pst pstdio.channels conversations list`.

Incoming payloads are staged before Slack receives an acknowledgement. Queue pressure leaves the event for Slack to retry. Slack Connect and bot messages are ignored. Assistant replies include the correlated final text, capped at 3,000 characters, and are addressed to the original thread. Session failures, missing final text and uncertain Slack deliveries appear in `pst pstdio.channels conversations list`.

## Use Supervisor

Open **Supervisor → Instructions → Channels**. Choose **Allow access** for a configured destination or **Add channel** to enter an exact app, workspace and channel ID. Review the audience before confirming. The approval includes the current identity and project memory. Review both before sharing them with everyone who can see that Slack thread. Private user memory is outside this integration.

In **Settings → Channels → Slack → Choose target**, select **Supervisor**. A thread stays on that agent and its dedicated session. Changing an approved Instructions or memory revision requires a renewed approval and binding. Replacing or disabling a binding retires its previous generation before publishing the local change. A missing or incompatible Supervisor extension stops the route and shows an unavailable target. Harness-only bindings work with Channels installed by itself.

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
