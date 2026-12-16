# channels

## 0.4.0

_2026-12-16_

### Minor Changes

- e7de2f9: Continue Slack alert threads in the Supervisor session that sent the alert and show Supervisor how to find earlier conversations.

## 0.3.0

_2026-12-16_

### Minor Changes

- 167bafc: Post a Supervisor's plan in the Slack thread as soon as it starts working. The final answer follows as a new reply, and a run that stops after its plan says so in the thread.
- 8a9d439: Share files with an agent from Slack. Uploads in an accepted thread are attached to the same request. Files that cannot be attached are named in the request and shown as a problem in Conversations.
- 5244191: Show 👀 on authorized Slack messages at admission until the reply starts or the request is skipped or fails. Grant the bot `reactions:write` and reauthorize existing Slack apps.

### Patch Changes

- 3186116: Connect once in Settings → Channels → Slack. Add a source per channel, choose who can start requests and when to respond, and route each source to a new session with a selected model, an existing session or Supervisor. Authorized tasks can send messages and reply to their original thread from the CLI. Requires extension API 0.6.7.
- cfa2ed8: Document that Supervisor channel approvals and bindings stay valid when Instructions, memory or configuration change.
- cd23000: Support the Prompt Studio 0.7 extension API.
- 2324d95: Show Slack reply and alert setup separately and let owners approve Supervisor alerts by choosing a routine and destination.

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
