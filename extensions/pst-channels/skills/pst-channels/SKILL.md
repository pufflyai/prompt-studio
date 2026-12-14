---
name: pst-channels
description: Configure a Slack connection and named destinations in Prompt Studio and inspect delivery receipts when Channels is installed.
---

Use qualified Channels commands in the linked local project.

- Read setup and connection status with `pst pstdio.channels status`.
- List configured aliases with `pst pstdio.channels destinations list`. An alias identifies a Slack channel or DM.
- Inspect delivery state with `pst pstdio.channels deliveries list` and `pst pstdio.channels deliveries show --id <delivery-id>`.
- With the project selected, choose **Settings → Channels → Slack**, enter the workspace ID and optional default channel ID, then save. Use **Open Slack tools** in the command palette for additional destinations, permissions, and troubleshooting. Leave the token in the environment hosting Prompt Studio. The owner grants the variable name `CHANNELS_SLACK_BOT_TOKEN` to this extension in Extensions.
- Production sends require a host that verifies the current task and an owner-issued grant for that task and destination. Check `pst pstdio.channels status` for `productionSendsAvailable` and use the exact grant ID with `pst pstdio.channels send`. Keep the same delivery key when retrying admission after a lost response. Keep tokens out of command arguments.
- For an uncertain receipt, inspect Slack before recording the result. Confirm the exact message timestamp when found, or abandon the receipt. An unexpected response can follow a successful post.
