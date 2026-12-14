# channels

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
