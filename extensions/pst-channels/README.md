# Channels for Prompt Studio

Channels sets up one Slack connection per local Prompt Studio project on the selected device. It verifies the installed bot against the configured Slack workspace, gives destinations readable aliases, and provides a journal for final-message delivery. An owner can authorize a task to post to one saved destination.

## Install

In a linked local project, install this package with `pst extensions add /absolute/path/to/extensions/pst-channels`. Production sends require a host with verified task authority. The extension pins Chat SDK and its Slack adapter at 4.47.0. It can be installed without Persistent Agents.

## Set up Slack

1. Install a bot for a single Slack workspace. For sends, grant `chat:write` and invite the bot to the intended channel. Use a workspace-level bot token. Keep the token in the Prompt Studio launch environment as `CHANNELS_SLACK_BOT_TOKEN`.
2. In Extensions, find Channels and allow that variable for the project and source. When you change the environment, restart Prompt Studio. Paste the token only into your environment configuration.
3. Open **Channels**, then **Add Slack connection**, and enter the Slack workspace ID beginning with `T`. The current device and project folder own the connection.
4. Choose **Verify and start Slack** on the connection row. **Verified** means Slack accepted the token and confirmed its workspace. Stop or restart from the same row. To correct the workspace ID, stop first and choose **Change Slack workspace**. The verification gateway runs while the local host and extension are active.
5. Under **Destinations**, add a lowercase alias and the exact Slack channel or DM ID. Check who can see that destination before saving it. Use **Change Slack destination** to correct its channel ID.

The gateway comes up with an outbound-only Slack adapter. Socket Mode and incoming Slack events are deferred until the adapter can acknowledge persisted ingress. Stop the connection before changing its Slack workspace or revoking the credentials in Slack. Removing the project extension stops its host-owned gateway. Source updates require a new environment grant.

```sh
pst pstdio.channels connections create --team-id T123
pst pstdio.channels connections start
pst pstdio.channels status
pst pstdio.channels destinations create --alias project-updates --channel-id C123
pst pstdio.channels destinations list
pst pstdio.channels connections stop
```

All configuration and inspection commands use the `pst pstdio.channels` namespace. Use `--help` for their input and expected revision fields. Pass a list result’s `nextCursor` as `--cursor` to continue browsing.

## Delivery and recovery

An unexpected supervisor exit can leave the last connection status visible until the next reconciliation. Prompt Studio cleans up the old gateway, and Channels starts a fresh generation on the assigned device. If a credential or workspace needs attention, fix the setup and choose **Verify and start Slack**.

Open **Authorization** in the authenticated dashboard and choose **Authorize Slack deliveries**. Select a saved destination and an exact task. Dashboard actions use your owner identity. A native agent task requires its session and request IDs. An automation requires the durable run ID and the original command reference. Set an expiry within 24 hours and a quota of 1–50 deliveries. Copy the grant ID from the table. Use **Revoke Slack authorization** to stop future attempts.

From the task you authorized, keep the same delivery key when retrying admission after a lost response. The runtime verifies the task's identity, saves a receipt and quota reservation together, then queues the Slack post. Use **Deliveries** to see whether Slack accepted it. The payload is a file reference. Each delivery keeps the exact team, channel and gateway generation selected at admission.

```sh
pst pstdio.channels send --destination project-updates --authorization-grant GRANT_ID --key summary-2026-12-11 --message 'The review build passed.'
```

Choose the dashboard test command or run `pstdio.channels test` from an authorized task to post the fixed connection-test text with a grant and delivery key. The same grant rules apply to tests and retries.

A lost response after a post is uncertain. Check the original Slack destination before recording a disposition under **Deliveries**. Use **Resolve uncertain delivery** and enter the delivery ID and revision. Confirm the Slack message timestamp if you find the post, or abandon the delivery. There is no automatic resend for uncertain outcomes. A definitive rate limit can become retryable after its provider delay.

The adapter state stores expiry, subscription, lock and queue metadata in local SQLite and keeps serialized values in files under the project's extension directory. Reconnect preserves unexpired entries. The extension has no native Slack analytics, routes, or bot-to-bot dispatch. A test transport verifies the first increment with loopback requests and synthetic tokens.

## Verify the package

```sh
bun run --cwd extensions/pst-channels test
bun run --cwd extensions/pst-channels typecheck
pst extensions check ./extensions/pst-channels
```
