# Channels for Prompt Studio

Channels sets up one Slack connection per local Prompt Studio project on the selected device. It verifies the installed bot against the configured Slack workspace, gives destinations readable aliases, and provides a journal for final-message delivery. This increment keeps the delivery machinery behind the production send gate while the host's task authorization contract is qualified.

## Install

In a linked local project, install this package with `pst extensions add /absolute/path/to/extensions/pst-channels`. It needs extension API 0.6.3 or later in the 0.6 series. The package uses the published Prompt Studio SDK 0.51.0 and pins Chat SDK and its Slack adapter at 4.47.0. It can be installed without Persistent Agents.

## Set up Slack

1. Install a bot for a single Slack workspace. For future sends, grant `chat:write` and invite the bot to the intended channel. Use a workspace-level bot token. Keep the token in the Prompt Studio launch environment as `CHANNELS_SLACK_BOT_TOKEN`.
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

Production `send`, `test`, and `deliveries retry` report that verified task authorization is unavailable. The extension records only file references, target IDs and receipt metadata for deliveries. A delivery is pinned to the original workspace, channel and generation.

A lost response after a post is uncertain. Check the original Slack destination before recording a disposition under **Deliveries**. Use **Resolve uncertain delivery** and enter the delivery ID and revision. Confirm the Slack message timestamp if you find the post, or abandon the delivery. There is no automatic resend for uncertain outcomes. A definitive rate limit can become retryable after its provider delay.

The adapter state stores expiry, subscription, lock and queue metadata in local SQLite and keeps serialized values in files under the project's extension directory. Reconnect preserves unexpired entries. The extension has no native Slack analytics, routes, or bot-to-bot dispatch. A test transport verifies the first increment with loopback requests and synthetic tokens.

## Verify the package

```sh
bun run --cwd extensions/pst-channels test
bun run --cwd extensions/pst-channels typecheck
pst extensions check ./extensions/pst-channels
```
