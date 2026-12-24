# Agent Quotas

Click **Agent quotas** in the status bar to see remaining allowances and reset times for every enabled harness that reports quotas. All limits stay visible under their harness name. The harness the status bar follows comes first, followed by the others in catalog order.

Each bar fills to the remaining allowance. Diagonal stripes mark the part you’re projected to use before reset. If you’re likely to run out early, the fill turns red and a message shows the projected total, for example “On track for 110% usage”. Hover over a reading for the projected total. Without a forecast, the fill stays solid.

If a refresh returns no data, the list, dashboard and status bar keep the last successful readings until new readings arrive. **Last updated** shows when they were measured. A clock marks saved values in the status bar. After a reset, the panel labels the saved balance **Previous window**. The chart keeps its history during an outage. Failed checks add no points to it.

If an older version cleared the last reading, Agent Quotas can recover the latest saved percentages and reset times from hourly history. Those records contain limit IDs but no display names or window lengths, so recovered charts use the IDs as labels and omit forecasts.

Harnesses without a saved reading show “No quota data available.” Any guidance from the harness appears below its name. If no harness has readings, the popover stays compact and hides the graph icon.

Use the graph icon to switch between the compact list and the dashboard. The dashboard always shows one full-width row per harness with all its limits visible. Each graph labels the current balance and projected usage at their respective points. A dashed line marks 100%. A hollow circle marks where the forecast crosses that limit before reset. Hover or use the keyboard to inspect readings. The forecast line and its endpoint are orange, even when projected usage exceeds the limit.

The status bar shows the icon of the harness it follows: the harness for the active saved session. Away from a session, it follows the saved project preference or the first enabled harness. Agent Quotas supports Claude Code, Codex, GitHub Copilot, OpenCode, and Pi when they report usage.

The footer refreshes its current harness every minute while visible. The popover refreshes all enabled quota-capable harnesses every minute while open, and the hourly schedule records readings in the background. Readings are reused for one minute or until a quota window resets. Usage history retains eight days and imports recent samples from Sessions and Home where available.

## Status bar warnings

The forecast extends the recorded consumption rate to the next reset after the first tenth of the window. The status bar uses the highest severity of the active harness’s windows.

| State | When |
| --- | --- |
| Warning | 20% or less remains, or projected usage reaches 100% at reset |
| Critical | 5% or less remains, or projected usage reaches 125% at reset |

## Commands

```sh
pst pstdio.agent-quotas quotas --json
pst pstdio.agent-quotas quotas --refresh --json
pst pstdio.agent-quotas status --json
pst pstdio.agent-quotas refresh
pst pstdio.agent-quotas select --provider harness-codex
```
