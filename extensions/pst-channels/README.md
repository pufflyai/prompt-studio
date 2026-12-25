# Channels for Prompt Studio

Channels sets up one Slack connection per Prompt Studio project. The selected device runs it from the project folder, whether or not the project syncs with Cloud. It verifies the installed bot against the configured Slack workspace, gives destinations readable aliases, and provides a journal for final-message delivery. Verified project tasks can post to saved destinations outside Supervisor channels.

## Install

Install Channels and [Slack for Channels](../channel-slack/README.md) on the assigned device. For local sources, run `pst extensions add /absolute/path/to/extensions/pst-channels` and `pst extensions add /absolute/path/to/extensions/channel-slack`. Use a host with extension API 0.6.8 or later for conditional steering and independently installed toolbar commands. Supervisor is optional.

**Restarting or updating an existing provider** — Leave Connect on. Channels checks the assigned device every minute and on project open. When Slack for Channels finishes loading or the network returns, the next worker resumes pending messages for the same installation. It checks Supervisor receipts before starting work. If delivery is uncertain, check the thread before resolving the receipt. Disabling or replacing the provider invalidates earlier work.

If the saved tokens are unavailable, unlock the device credential store. Channels checks for the same workspace and, for inbound connections, the same app before restarting. Check that the bot has `users:read` and reinstall the Slack app after changing permissions. If access is still missing, open **Settings → Channels → Slack**, choose **Edit connection**, and save the bot and app tokens again.

**Waiting for authorization** — A routine lookup or permission check can be temporarily unavailable. After five minutes, Channels backs off that delivery and checks again once a minute while the gateway continues serving other conversations. In `pst pstdio.channels deliveries list`, `authorization_pending` with a `retryAt` time means the delivery is still scheduled. Check that Supervisor and the routine are available on the assigned device. Leave the original request in place to avoid duplicate work.

**Before rolling back Channels** — Pause routines and ask senders to hold new requests. Leave the current worker connected. Check every page of `pst pstdio.channels conversations list` and `pst pstdio.channels deliveries list`. Wait for active conversations, queued sends, sends in progress and scheduled retries to finish. Check uncertain receipts against Slack. If work cannot drain, postpone the rollback and restore access on the current version first.

The lists only cover work Channels has accepted. If admission returns `retry` (for example, when the inbox is full), Channels leaves the event unacknowledged so Slack can retry it. Compare recent mentions and thread replies in Slack with the conversation records. Wait for redelivery and check the lists again. Postpone rollback while any request is unaccounted for. If retries stop, verify whether the request ran before asking the sender to repeat it.

An older worker can mark unsent or rate-limited posts older than 15 minutes as `retry_window_expired`. Upgrading again cannot restore the lost retry information. If this happened, inspect each affected delivery with `pst pstdio.channels deliveries show --id <id>`. Check the original thread and the completed agent work before manually posting a missing answer. Avoid rerunning the agent or resending anything you cannot verify.

**Migrating from bundled Slack** — Have both packages available before changing the installation. Stop the old connection before enabling Slack for Channels. Update Channels in place to keep its project records. Reconnect in the same project with the original workspace and app. The new provider cannot read credentials saved by Channels. Leave a previously disconnected account off. Check saved sources, member lists and deliveries before testing a thread. Check Slack before resolving any uncertain receipt. Channels never resends it automatically.

See the [provider commands](../channel-slack/README.md#provider-commands) for adding another service.

## Set up Slack

1. Install a bot for a single Slack workspace. Grant the bot `chat:write`, `files:read` and `files:write` and invite the bot to the intended channel. For replies, [configure Socket Mode, read permissions and event subscriptions](#accept-slack-threads) before entering tokens. Use the same app for both tokens.
2. In **Settings**, expand **Channels** under **Project** and choose **Slack**. Enter **Slack bot token**. To receive messages, also enter **App token (to receive messages)**. Click **Save**. Check the workspace name.
3. Once Slack shows **Connected** with an app token, click **+** beside **Sources** and paste a Slack channel link or ID. Invite the app to that channel.
4. In **Allowed users**, enter Slack profile links or member IDs separated by commas. **Leaving this blank allows everyone in the channel to start requests.** Everyone who can see the thread can read replies.
5. **Respond to** defaults to **Mentions and follow-ups**. Allowed users can continue a thread without mentioning the app again. Choose **Mentions only** to require a mention for each channel reply.
6. Choose one **Target**. **New session** starts a session per thread with the provider, model and options you select. An existing session shares context across threads. Choose [Supervisor](#use-supervisor) to use its instructions and project memory. Click **Add source** to save.

Mention the app from an allowed account and verify its reply in the thread. Repeat for each Slack channel. Expand one or more channels to edit their settings inline. Select the model to change its options. Use **Save changes** or **Reset** at the top of Slack settings for all pending edits, including collapsed channels. The trash button (**Remove source**) stops incoming requests for that channel. Routine alerts and sends to destinations created automatically with this source stop too. Independently saved destinations remain available. While connected, expand the workspace name to see masked, read-only tokens. To replace them, click the pencil (**Edit connection**) and confirm. Slack disconnects, the token fields open, and saving reconnects with the new tokens. To discard unsaved token changes, choose **Reset**, then **Cancel editing** to reconnect with the saved tokens. To disconnect, turn **Connect** off and save. Prompt Studio stores tokens in the host credential manager (Keychain on macOS). Blank credential fields keep saved values. To forget a token, click **Remove** beside its field and save. Removing a token alone leaves Slack disconnected. After removing only the app token, choose **Cancel editing** to reconnect for sending only. If you removed the bot token, enter a replacement and save.

Slack connections can handle outbound delivery alone or also accept threads through Socket Mode. Stop the connection before changing its Slack workspace or revoking the credentials in Slack. Removing the project extension stops its host-owned gateway. Tokens saved in Settings stay available across verified updates from the same registry in the same folder when the requested names stay the same. If the requested credentials or the extension source change, re-enter the tokens in **Settings → Channels → Slack**.

```sh
pst pstdio.channels connections create --team-id T123
pst pstdio.channels connections start
pst pstdio.channels status
pst pstdio.channels destinations list
pst pstdio.channels connections stop
```

All configuration and inspection commands use the `pst pstdio.channels` namespace. Use `--help` for their input and expected revision fields. Pass a list result’s `nextCursor` as `--cursor` to continue browsing.

## Supervisor alerts

Channels reserves automated posts in a Supervisor channel for its routine alerts. Direct task sends and tests to that channel are blocked across all aliases, including during a target change. Owners can still test the connection. For other automated messages, use a separate channel. For an incoming request, answer in its thread.

If `pst pstdio.channels status` shows `supervisorAlerts: off` with Supervisor already selected, edit the source and save it again. Keep the allowed users and response mode. Verify the status becomes `active`. Check the next alert receipt before assuming delivery. If delivery fails, record the problem in Activity and avoid asking another session to resend it.

Save a Slack source with **Supervisor** as its target. Supervisor can post questions and alerts during a routine, wake or Activity request to its default Slack source. If the default doesn’t match, Channels uses the only matching source. When several sources match and none is the default, the message stays in Activity. Use `pst pstdio.channels deliveries list` to check delivery.

To stop alerts, pause the routine, change the target or disable the source. Editing a routine keeps the route and cancels pending posts from the previous revision. If your source predates this change, save it once to enable alerts.

Use `pst pstdio.channels post --message "Should I skip this review?"` during the run. Supply Markdown up to 3,000 characters or use `--message-file <project-file-id>`. A Slack request posts in its original thread. Other Supervisor requests post in the source channel. The owner can allow additional saved destinations in **Settings → Channels → Slack → Edit source → Post targets**. Use `--target <alias>` to choose one. Use the same `--key` to retry within that request. Without a key, Channels deduplicates by target, text and file contents including names.

To send a screenshot with the question, run `pst pstdio.channels post --message "Is this the expected result?" --files '["shots/result.png"]' --key result`. The workspace paths and limits under [Share files](#share-files) apply to both commands. Check that the selected audience may see every file.

`post` waits up to 30 seconds for delivery. Success includes the destination, delivery ID and Slack receipt. Channels retries the timestamp lookup for channel-level uploads so replies can reach Supervisor. If the timestamp remains unavailable, confirm it manually in the delivery journal. Rejection, lost confirmation and timeout return errors. A pending delivery can still arrive. Check `pst pstdio.channels deliveries list` and Slack before retrying. Reuse the same key and payload to check the original delivery without sending a duplicate.

To answer an alert in its original Supervisor session, set up the destination as a Slack source targeting that Supervisor before the alert is sent. Choose **Mentions and follow-ups** to answer in the thread without mentioning the bot. With **Mentions only**, mention the bot in your reply. Allowed users still apply. A sending-only destination cannot receive replies.

Allowed users can also reply to confirmed task messages in a channel bound to Supervisor. The request includes the original message and starts a separate thread conversation, even when routine alerts are off. The source’s mention settings still apply.

Older messages sent to an independently saved destination may lack a source revision. Channels accepts those replies only if an earlier inbound message confirms that the same legacy project Supervisor source was already in use when the update was queued. Without that evidence, mention the app to start a request. New sends record the source revision and need no earlier conversation.

New alerts with a confirmed Slack timestamp link back to the routine session. Each reply includes the original alert so Supervisor can tell which question you answered. Several alerts can share a session when a routine reuses it. Changing the source retires that link. Update both Supervisor and Channels for this feature.

## Delivery and recovery

Older destinations lack a record of who saved them. After upgrading, a matching active source keeps them usable. For a send-only destination, save it once with **Change Slack destination**.

Channels checks Slack when the project opens and once a minute while Prompt Studio is running. It reconnects on the assigned device after an interruption or when the original folder becomes available again. Turning Slack off keeps it off. If the credentials are invalid or the bot belongs to another workspace, correct the tokens in Settings and reconnect.

The owner can add a send-only destination with **Add Slack destination** in the command palette. Verified tasks in this project can send messages to those destinations on the assigned device. Check who can read the channel before saving it. Changing a destination stops pending messages for its previous audience.

```sh
pst pstdio.channels send --destination project-updates --message 'The review build passed.'
```

Omit `--destination` for the default. Use `pst pstdio.channels test` to send a connection test. Within one task, identical sends reuse a receipt. Use a distinct `--key` to repeat a message intentionally and reuse that key when retrying.

A session answering a Slack request can run `pst pstdio.channels reply --message 'The fix is ready.'` to replace its automatic final reply. This queues one reply for the originating thread.

A lost response after a post is uncertain. Check the original Slack destination before resolving the delivery by ID and revision. Confirm the Slack message timestamp if you find the post, or abandon the delivery. There is no automatic resend for uncertain outcomes. A definitive rate limit can become retryable after its provider delay.

The adapter state stores expiry, subscription, lock and queue metadata in local SQLite and keeps serialized values in files under the project's extension directory. Reconnect preserves unexpired entries. The extension has no native Slack analytics, routes, or bot-to-bot dispatch. A test transport verifies the first increment with loopback requests and synthetic tokens.

## Accept Slack threads

For a native working indicator, enable AI features (the agent messaging experience) in the Slack app and grant the bot `chat:write`. Channels uses [assistant.threads.setStatus](https://docs.slack.dev/reference/methods/assistant.threads.setStatus/) for ordinary Slack threads. It shows the app as thinking after the audience and binding checks pass. Channels uses French for French-language Slack conversations and English when the locale is missing or unsupported. The gateway refreshes the status every minute because Slack expires it after two minutes. The first reply, including an opening plan, or the end of the request clears it. Queued requests in the same thread keep the indicator active.

Grant `reactions:write` for bot reactions and reinstall the Slack app after changing scopes. Supervisor adds 👀 to each accepted message and clears it on the first reply (including a plan), failure or cancellation. For regular sessions, if Slack rejects or rate-limits the status, Channels tries to acknowledge the original message with 👀 until the answer starts or the request ends. Messages and replies still work if Slack denies both indicators.

Grant the bot the read scope for each conversation type it can reply to. Use `channels:read` for public channels, `groups:read` for private channels, `im:read` for DMs, and `mpim:read` for group DMs. Channels checks the current audience before every thread reply and withholds the reply if Slack reports an external or pending share, or the audience cannot be verified.

1. Enable Socket Mode and event subscriptions in the Slack app. Give the app token the `connections:write` scope and the bot `users:read` for app lookup.
2. Subscribe to `app_mention` and the message events for conversations the bot will handle, such as `message.channels`, `message.groups` or `message.im`. Give the bot the corresponding read scopes and invite it to the authorized channels. Use the same app installation for both tokens.
3. [Set up Slack](#set-up-slack) in Settings and mention the bot in the configured channel. In an allowed DM, a top-level message starts a conversation.

Replies also sent to the channel stay in their original thread. Quoting a message does not start a conversation by itself. For a new request, mention the app in a new message. Editing a previous message does not submit it again.

Check Conversations for missing answers and rejected messages. Split long requests into messages of up to 12,000 characters. Very large encoded messages may need shorter parts.

Channels keeps a thread’s session across restarts. Earlier Slack history is never fetched. Changing the target retires the old route. To inspect a prior session, use `pst pstdio.channels conversations list`.

### Share files

To attach screenshots to the normal final answer, run this once from the active Slack request before finishing.

```sh
pst pstdio.channels reply --files '["screenshots/before.png","screenshots/after.png"]'
```

Supported files are PNG, JPEG, GIF, WebP, PDF and UTF-8 text with a .txt, .md, .csv or .json extension. Choose up to 10 nonempty files in the current workspace, up to 10 MiB combined. For files over 1 MiB, use a folder with at most 500 entries so the workspace can report their size. Channels snapshots the files when you run the command. Add `--message` to replace the final text. After successful completion, Slack shows the files with the first part of the answer in the original thread. File replies use the multiple-message format on streaming sources. Text-only replies keep their selected format. The Slack provider must support `replyFiles`. A successful thread upload records the first Slack file ID as its receipt. When Slack identifies the message in that thread, `post` also returns `messageTs` for `react --message-ts`. If Slack omits that timestamp, the file receipt still confirms delivery.

Members can share files with the agent in an accepted thread, in a message on its own or together with text or a mention. The bot needs `files:read` for incoming files and `files:write` for answers. In [Your Apps](https://api.slack.com/apps), select the existing app. Open **OAuth & Permissions → Scopes → Bot Token Scopes**. Keep the existing scopes and add both file scopes. Choose **Reinstall to Workspace** and approve access in the original workspace. If Slack issues a new bot token, choose **Edit connection** in **Settings → Channels → Slack**, enter the new token and save. The Slack provider reads each file with the bot token. Channels uploads the bytes as a session attachment on the same request. The token and Slack's private file links never leave the gateway.

- Channels attaches Slack-hosted uploads and text snippets in the session attachment formats: PDF, CSV, XLSX, text, Markdown, PNG, SVG and code files.
- A file can be up to 25 MB. A message can attach up to 10 files and 50 MB in total.
- Files stored outside Slack, such as Google Drive links, canvases, lists and deleted files, are not downloaded. Downloads follow no redirects.
- Channels tries each file up to five times for temporary network or Slack server failures. When Slack limits requests, Channels waits as long as Slack asks within the same retry budget. A file is left out and named if Slack asks for a pause longer than two minutes or the attempts run out.
- The request names every file the agent did not receive and the reason, and Conversations shows a problem for that request.
- Retries reuse files that were already uploaded. Uploads that never reach a request are removed when it is skipped or fails.

Supervisor bindings need an Agents extension that accepts attachments on `external-start` and `external-continue`. Messages without files work with earlier versions.

A thread reply sent while its agent is still working goes to the agent right away, when the agent can take messages mid-turn. It joins the running request, so the thread gets one answer for both messages. Agents that cannot take messages mid-turn queue the reply and answer it after the current request.

Incoming payloads are staged before Slack receives an acknowledgement. Queue pressure leaves the event for Slack to retry. Slack Connect and bot messages are ignored. Assistant replies include the correlated final text, capped at 3,000 characters, and are addressed to the original thread. Session failures, missing final text and uncertain Slack deliveries appear in `pst pstdio.channels conversations list`.

Slack cannot open Prompt Studio page links such as `/projects/…/ticket?resource=…`, because they have no origin. Before posting, Channels rewrites each such Markdown link to the `pst://extension-resource/…` link it carries, which opens the desktop app at that ticket or resource. Page links without a valid resource, or whose resource names another project or repeats its identity, keep only their text. Links in code stay as written, including inline code that holds shorter backtick runs. A long reply is rewritten as a whole before it is split, and splits keep each rewritten link in one message. Slack reads each message on its own, so a code block cut between messages is closed at the end of one and reopened at the start of the next; the text after the block, links included, never shows as code. A fence line that cannot fit in one message is cut after its marker. Code blocks whose fences are longer than 100 characters are not closed and reopened. A reply that only fits the eight-message limit by cutting at the size limit is cut there instead. A reply whose first messages were posted before an upgrade finishes with the split it started with, rewriting the links in each message it still sends; a streamed reply started before an upgrade appends the rest of its original text unchanged, and one whose posted messages match no split is marked uncertain instead of being counted as sent.

## Use Supervisor

In **Settings → Channels → Slack**, click **+** beside **Sources** or expand a channel, select **Supervisor** as the target and save. Allowed members can use Supervisor’s instructions and project memory. Everyone who can see the thread can read replies. New threads use the current instructions and project memory. Existing threads stay with their original session. Private user memory stays outside this integration.

Replacing or disabling a binding retires its previous generation before publishing the local change. A missing or incompatible Supervisor extension stops the route and shows an unavailable target. Harness-only bindings need Channels and their provider.

During a Slack request, run `pst pstdio.channels react --emoji white_check_mark` to mark the original message. Add `--message-ts 1710000001.000002` to select a message Channels knows in that thread. Add `--remove` to remove only the bot’s reaction. Use Slack names without surrounding colons. These reactions survive the normal reply. Slack may reject a name or rate-limit a reaction without affecting the reply.

For new sessions, existing sessions and Supervisor, Channels posts the agent’s opening explanation to the thread as soon as the run produces it: once the agent moves on to reasoning or a tool, waits for an approval, or leaves a complete sentence unchanged for five seconds. A quiet acknowledgement (`NO_SLACK_REPLY`) never posts. The final answer then posts as a new reply below the plan, in the binding's reply format, without repeating it. If the plan was the whole answer, nothing more posts. If the run fails, is cancelled, loses its session, or ends without an answer, Channels adds a reply saying the request stopped and some steps in the plan may not have been done. If Slack refuses that note, the conversation shows the problem so someone can tell the thread.

The plan and the note use the same current authorization as a final reply, and an early plan requires the same active request. A revoked or changed binding receives nothing. A retryable opening stays ahead of posts and the final reply until delivery succeeds or the retry window ends. Failed or cancelled runs withdraw unsent plans. Slack messages ask the agent to open with one or two sentences about what it will do.

The version 1 command contract uses the public Supervisor references `external-policy`, `external-fence-binding`, `external-start`, `external-continue`, and `external-receipt`. Saving a source resolves its Supervisor directly. Session operations require the original Channels supervisor automation on the assigned device. Queued thread replies carry the Slack bot identity verified when the event arrived. A different bot cannot resume delivery. Requests pin the Supervisor, Slack app, workspace, channel, thread and source generation. Slack controls who can see the thread. Messages and attachments added directly to a Slack-linked Prompt Studio session become context for that channel's replies.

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
