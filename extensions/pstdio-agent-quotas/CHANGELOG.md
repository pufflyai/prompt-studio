# agent-quotas

## 0.4.3

_2027-01-02_

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.4.2

_2026-12-30_

### Patch Changes

- 008183c: Use the same version of the shared UI components as the other extensions.

## 0.4.1

_2026-12-26_

### Patch Changes

- 7168aee: Keep the last successful quota readings and charts visible when a refresh fails.

## 0.4.0

_2026-12-23_

### Minor Changes

- 32a2870: Show all enabled quotas together with striped forecasts and projected overages. Use the graph icon to see balances, projections and limit crossings in one dashboard row per harness.

## 0.3.4

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.3.3

_2026-12-15_

### Patch Changes

- ee95051: Show the harness icon in the Agent Quotas status bar meter instead of its short name, and keep harness icons visible in dark themes.

## 0.3.2

_2026-12-14_

### Patch Changes

- 63c0735: Keep navigation groups collapsed when revisiting a subnavigation, preload themed status widget details, and size the quota widget to the readings it has.

## 0.3.1

_2026-12-08_

### Patch Changes

- db81f06: Refresh visible quota readings every minute and remove the popover refresh button and leading icons from the status bar and popover header.

## 0.3.0

_2026-12-03_

### Minor Changes

- 6a283e3: Move quota readings and history from Sessions into an expandable Agent Quotas status-bar popover. The readout follows the harness of the active session and stays stable as harnesses switch. The popover opens on the current harness and can show all harnesses with the current one first, or chart one harness at a time.

### Patch Changes

- c8e795e: Keep quota history in Agent Quotas only. Agent Quotas no longer imports quota samples from Home, and Home no longer offers a quota history command.

## 0.2.0

_2026-11-30_

### Minor Changes

- 09ba5b8: Offer Agent Quotas in the extension catalog, off by default: the status bar shows how much of the selected agent's 5-hour and weekly allowance is left, colored by a forecast at the current pace, with every quota window and a harness dropdown in its popover.
