# Channels for Prompt Studio

Channels sets up one Slack connection per Prompt Studio project. The selected device runs it from the project folder, whether or not the project syncs with Cloud. It verifies the installed bot against the configured Slack workspace, gives destinations readable aliases, and provides a journal for final-message delivery. An owner can authorize a task to post to one saved destination.

## Install

In the linked project on that device, install this package with `pst extensions add /absolute/path/to/extensions/pst-channels`. Production sends require a host with verified task authority. The extension pins Chat SDK and its Slack adapter at 4.47.0. It can be installed without Persistent Agents.

## Set up Slack

1. Install a bot for a single Slack workspace. Grant `chat:write` and invite the bot to the intended channel. For replies, [configure Socket Mode, read permissions and event subscriptions](#accept-slack-threads) before entering tokens. Use the same app for both tokens.
2. In **Settings**, expand **Channels** under **Project** and choose **Slack**. Enter **Slack bot token**. To receive messages, also enter **App token (to receive messages)**. Click **Save**. Check the workspace name.
3. Once Slack shows **Connected** with an app token, choose **Add source** and paste a Slack channel link or ID. Invite the app to that channel.
4. In **Allowed users**, enter Slack profile links or member IDs separated by commas. **Leaving this blank allows everyone in the channel to start requests.** Everyone who can see the thread can read replies.
5. Under **Respond to**, choose **Mentions only** (default) or **Mentions and follow-ups** to continue a thread without another mention.
6. Choose one **Target**. **New session** starts a session per thread with the provider, model and options you select. An existing session shares context across threads. For **Supervisor**, [approve the audience](#use-supervisor) first. Click **Add source** to save.

Mention the app from an allowed account and verify its reply in the thread. Repeat for each Slack channel. **Edit source** loads its current settings. **Remove source** stops incoming requests for that channel. Outbound permissions are separate. To disconnect or replace credentials, turn **Connect to Slack** off and save. Prompt Studio stores tokens in the host credential manager (Keychain on macOS). Blank credential fields keep saved values. To forget a token, click **Remove** beside its field and save.

Slack connections can handle outbound delivery alone or also accept threads through Socket Mode. Stop the connection before changing its Slack workspace or revoking the credentials in Slack. Removing the project extension stops its host-owned gateway. Tokens saved in Settings stay available across verified updates from the same registry in the same folder when the requested names stay the same. If the requested credentials or the extension source change, re-enter the tokens in **Settings → Channels → Slack**.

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

1. Adding a source saves a destination. For sending only, run **Add Slack destination** from the command palette. Verify who can read the channel. Connecting Slack or adding a source leaves alerts off until the owner approves them.
2. Open **Supervisor → Routines**, choose **Edit** on an enabled routine such as **Check project status**, and review the saved prompt. Note the eight characters beside **Saved version** and close the editor.
3. Run **Approve Supervisor alerts in Slack** from the command palette. Match the version and routine name. Choose the destination, check the workspace and channel IDs, then confirm. If the version changed, review the updated prompt first. This replaces any previous alert approval for the project.
4. Reopen **Settings → Channels → Slack** or run `pst pstdio.channels status` to check `supervisorAlerts`. Review again after editing, pausing or resuming the routine or changing its audience. Run **Turn off Supervisor alerts in Slack** to revoke approval.

For a custom routine, ask Supervisor to return only a JSON object such as `{"activity":"Check complete","channel":"Review needed"}`. Use a nonempty Activity summary and a channel message of 1–3,000 characters, or `"channel":null` to stay quiet. A plain text reply stays in Activity.

To answer an alert in its original Supervisor session, set up the destination as a Slack source targeting that Supervisor before the alert is sent. Choose **Mentions and follow-ups** to answer in the thread without mentioning the bot. With **Mentions only**, mention the bot in your reply. Allowed users still apply. A sending-only destination cannot receive replies.

New alerts with a confirmed Slack timestamp link back to the routine session. Each reply includes the original alert so Supervisor can tell which question you answered. Several alerts can share a session when a routine reuses it. Changing the source retires that link. Update both Supervisor and Channels for this feature.

The selected routine can send one message per run. Use `pst pstdio.channels deliveries list` to check Slack delivery. For manual configuration, use **Configure Supervisor alerts** with the routine ID and revision from `pst pstdio.agents routines show --routine-id <id>` and the destination from `pst pstdio.channels destinations list`.

## Delivery and recovery

Channels checks Slack when the project opens and once a minute while Prompt Studio is running. It reconnects on the assigned device after an interruption or when the original folder becomes available again. Turning Slack off keeps it off. If the credentials are invalid or the bot belongs to another workspace, correct the tokens in Settings and reconnect.

The workbench command palette includes **Authorize Slack deliveries**, **Revoke Slack authorization** and **Resolve uncertain delivery**. Use **Change Slack destination** with the alias `default` to replace an old workspace’s default. Confirm the new audience and issue fresh grants.

Sending outside the originating thread requires an owner-issued grant for a specific task and destination. A native agent task requires its session and request IDs. An automation requires the durable run ID and the original command reference. Set an expiry within 24 hours and a quota of 1–50 deliveries. Channels selects the single matching grant for the verified task and destination. Use `--authorization-grant` if several apply.

From the task you authorized, keep the same delivery key when retrying admission after a lost response. The runtime verifies the task's identity, saves a receipt and quota reservation together, then queues the Slack post. Use `pst pstdio.channels deliveries list` to see whether Slack accepted it. The payload is a file reference. Each delivery keeps the exact team, channel and gateway generation selected at admission.

```sh
pst pstdio.channels send --channel project-updates --message 'The review build passed.'
```

Omit `--channel` for the default destination. You can also use its Slack name when Slack supplied one, or a saved alias. Identical messages for the same grant and destination reuse a receipt. Specify a distinct `--key` to intentionally repeat a message.

A session answering a Slack request can run `pst pstdio.channels reply --message 'The fix is ready.'` to replace its automatic final reply. This queues one reply for the originating thread. It requires the exact active request and normal final-message delivery. Posting waits for successful completion and renewed access checks.

Run `pst pstdio.channels test` from an authorized task to post the fixed connection-test text with a grant and delivery key. The same grant rules apply to tests and retries.

A lost response after a post is uncertain. Check the original Slack destination before resolving the delivery by ID and revision. Confirm the Slack message timestamp if you find the post, or abandon the delivery. There is no automatic resend for uncertain outcomes. A definitive rate limit can become retryable after its provider delay.

The adapter state stores expiry, subscription, lock and queue metadata in local SQLite and keeps serialized values in files under the project's extension directory. Reconnect preserves unexpired entries. The extension has no native Slack analytics, routes, or bot-to-bot dispatch. A test transport verifies the first increment with loopback requests and synthetic tokens.

## Accept Slack threads

For a native working indicator, enable AI features (the agent messaging experience) in the Slack app and grant the bot `chat:write`. Channels uses [assistant.threads.setStatus](https://docs.slack.dev/reference/methods/assistant.threads.setStatus/) for ordinary Slack threads. It shows the app as thinking after the audience and binding checks pass. Channels uses French for French-language Slack conversations and English when the locale is missing or unsupported. The gateway refreshes the status every minute because Slack expires it after two minutes. The first reply, including an opening plan, or the end of the request clears it. Queued requests in the same thread keep the indicator active.

Grant `reactions:write` for the 👀 fallback and reinstall the Slack app after changing scopes. If Slack rejects or rate-limits the status, Channels tries to acknowledge the original message with 👀 until the answer starts or the request ends. Messages and replies still work if Slack denies both indicators.

Grant the bot the read scope for each conversation type it can reply to. Use `channels:read` for public channels, `groups:read` for private channels, `im:read` for DMs, and `mpim:read` for group DMs. Channels checks the current audience before every thread reply and withholds the reply if Slack reports an external or pending share, or the audience cannot be verified.

1. Enable Socket Mode and event subscriptions in the Slack app. Give the app token the `connections:write` scope and the bot `users:read` for app lookup.
2. Subscribe to `app_mention` and the message events for conversations the bot will handle, such as `message.channels`, `message.groups` or `message.im`. Give the bot the corresponding read scopes and invite it to the authorized channels. Use the same app installation for both tokens.
3. [Set up Slack](#set-up-slack) in Settings and mention the bot in the approved channel. In an allowed DM, a top-level message starts a conversation.

Channels keeps a thread’s session across restarts. Earlier Slack history is never fetched. Changing the target retires the old route. To inspect a prior session, use `pst pstdio.channels conversations list`.

### Share files

Members can share files with the agent in an accepted thread, in a message on its own or together with text or a mention. Give the bot the `files:read` scope. For an existing app, add the scope, then reinstall the app to the workspace so Slack grants it. If Slack issues a new bot token, stop the connection in **Settings → Channels → Slack** by turning **Connect to Slack** off and saving, enter the new token, then turn **Connect to Slack** on and save. The gateway reads each file from Slack with the bot token and uploads it as a session attachment on the same request. The token and Slack's private file links never leave the gateway.

- Channels attaches Slack-hosted uploads and text snippets in the session attachment formats: PDF, CSV, XLSX, text, Markdown, PNG, SVG and code files.
- A file can be up to 25 MB. A message can attach up to 10 files and 50 MB in total.
- Files stored outside Slack, such as Google Drive links, canvases, lists and deleted files, are not downloaded. Downloads follow no redirects.
- When Slack limits requests, Channels waits as long as Slack asks and tries each file up to five times. A file is left out and named if Slack asks for a pause longer than two minutes or the attempts run out.
- The request names every file the agent did not receive and the reason, and Conversations shows a problem for that request.
- Retries reuse files that were already uploaded. Uploads that never reach a request are removed when it is skipped or fails.

Supervisor bindings need an Agents extension that accepts attachments on `external-start` and `external-continue`. Messages without files work with earlier versions.

Incoming payloads are staged before Slack receives an acknowledgement. Queue pressure leaves the event for Slack to retry. Slack Connect and bot messages are ignored. Assistant replies include the correlated final text, capped at 3,000 characters, and are addressed to the original thread. Session failures, missing final text and uncertain Slack deliveries appear in `pst pstdio.channels conversations list`.

## Use Supervisor

Open **Supervisor → Instructions → Channels**. Choose **Allow access** for a configured destination or **Add channel** to enter an exact app, workspace and channel ID. Review the audience before confirming. Each new Slack conversation starts with the current Instructions and project memory. Replies to routine alerts use the original session’s Instructions and memory. Review both before sharing them with everyone who can see that Slack thread. Private user memory is outside this integration.

In **Settings → Channels → Slack → Add source** or **Edit source**, select **Supervisor**. A thread stays on that agent and its original session. Editing Instructions, memory or configuration keeps the approval and binding. New threads use the current Instructions and memory. Replacing or disabling a binding retires its previous generation before publishing the local change. A missing or incompatible Supervisor extension stops the route and shows an unavailable target. Harness-only bindings work with Channels installed by itself.

When a Slack message reaches a Supervisor thread, Channels posts the Supervisor's opening explanation to the thread as soon as the run produces it: once the Supervisor moves on to reasoning or a tool, waits for an approval, or leaves a complete sentence unchanged for five seconds. A quiet acknowledgement (`NO_SLACK_REPLY`) never posts. The final answer then posts as a new reply below the plan, in the binding's reply format, without repeating it. If the plan was the whole answer, nothing more posts. If the run fails, is cancelled, loses its session, or ends without an answer, Channels adds a reply saying the request stopped and some steps in the plan may not have been done. If Slack refuses that note, the conversation shows the problem so someone can tell the thread.

The plan and the note use the same current authorization as a final reply, and the plan also requires the same request to be still active. A revoked or changed binding receives nothing. A plan that has not reached Slack when the run ends is withdrawn so it cannot arrive after the answer. Supervisor messages ask it to open with one or two sentences about what it will do.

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
