# channel-slack

## 0.1.3

_2026-12-30_

### Patch Changes

- 8841156: Build views from Prompt Studio's components.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.
- 155080b: Show the sender’s Slack display name on messages and replies in Supervisor Activity when available.

## 0.1.2

_2026-12-26_

### Patch Changes

- 0720fbb: Resume pending Slack conversations after an extension reload, restart or connection loss without repeating accepted Supervisor requests.

## 0.1.1

_2026-12-23_

### Patch Changes

- e5e7765: Report stalled gateways offline so Channels can restart delivery before queued alerts expire.

## 0.1.0

_2026-12-21_

### Minor Changes

- c6ba297: Install Slack separately alongside Channels and reconnect the same Slack app to keep saved routes, permissions and thread history. Supervisor can now continue conversations from other channel providers.
- c4a42b4: Attach screenshots and files directly to Slack answers and mid-run posts. The post command now returns a Slack receipt or reports a delivery error. Threaded file posts also return a message timestamp for reactions when Slack supplies one. Grant the bot `files:read` and `files:write` and reinstall the existing app.
- b0447c3: Show 👀 until Supervisor replies and let agents add or remove bot reactions in their Slack thread.

### Patch Changes

- 26b018e: Show opening and final messages automatically and let active requests post updates to Activity and approved Slack destinations.
