# Agent Quotas

Click **Agent quotas** in the status bar for a list of enabled harnesses, their remaining allowance, and reset times. Choose **Detailed view** to replace the progress bars with usage history and forecast plots.

The status bar shows the icon of the harness it follows: the harness for the active saved session. Away from a session, it follows the saved project preference or the first enabled harness. Agent Quotas supports Claude Code, Codex, GitHub Copilot, OpenCode, and Pi when they report usage.

The footer refreshes its current harness every minute while visible. The popover refreshes all enabled quota-capable harnesses every minute while open, and the hourly schedule records readings in the background. Readings are reused for one minute or until a quota window resets. Usage history retains eight days and imports recent samples from Sessions and Home where available.

## Warnings

The forecast extends the recorded consumption rate to the next reset after the first tenth of the window. The harness takes the highest severity of its windows.

| State | When |
| --- | --- |
| At risk | 20% or less remains, or projected usage reaches 100% at reset |
| Critical | 5% or less remains, or projected usage reaches 125% at reset |

## Commands

```sh
pst pstdio.agent-quotas quotas --json
pst pstdio.agent-quotas quotas --refresh --json
pst pstdio.agent-quotas status --json
pst pstdio.agent-quotas refresh
pst pstdio.agent-quotas select --provider harness-codex
```
