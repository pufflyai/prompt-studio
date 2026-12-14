# channels

## 0.2.3

_2026-12-14_

### Patch Changes

- baa3f9d: Explain when Slack credentials remain available across verified Channels updates.

## 0.2.2

_2026-12-14_

### Patch Changes

- a0ebd92: Set up Slack in Settings → Channels. Save the workspace and optional default channel together. Hosts with credential fields also accept tokens in Settings. Open Slack tools from the command palette for permissions and troubleshooting.

  Owners can approve a Supervisor routine to send alerts to a saved Slack destination and disable those alerts from Slack tools.

## 0.2.1

_2026-12-14_

### Patch Changes

- 94228b8: Start Slack connections from the bundled Channels runtime so published installs include the gateway's dependencies.

## 0.2.0

_2026-12-13_

### Minor Changes

- 3e1d47c: Add a standalone Slack Channels extension for local connection verification, named destinations, and delivery receipt inspection. Sending waits for host-verified authorization.

### Patch Changes

- bb36f88: Open Channels from the shared Go menu and translate the Slack delivery resolution choices.
- 0ba71f7: Route approved Slack threads to Supervisor, support streaming replies and expose configured destinations for channel access.
