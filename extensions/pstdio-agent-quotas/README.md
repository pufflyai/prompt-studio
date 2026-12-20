# Agent Quotas

Click **Agent quotas** in the status bar to see remaining allowances and reset times for every enabled harness that reports quotas. Each time you open the popover, all sections start expanded. The harness the status bar follows comes first, followed by the others in catalog order.

Click a harness row or its chevron to hide or show all its limits together. Each bar fills to the remaining allowance. Diagonal stripes mark the part you’re projected to use before reset. If you’re likely to run out early, the fill turns red. Hover over a reading for the projected total. Without a forecast, the fill stays solid.

Choose **Expand dashboard** to compare usage and forecasts side by side. Each harness has one card with a history graph for each of its limits. The graphs show the current balance, projected use and reset time. The cards stack in one column on narrow screens and on older versions of Prompt Studio that use fixed-width popovers. **Collapse dashboard** returns to the list with your sections still expanded or collapsed as you left them.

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
