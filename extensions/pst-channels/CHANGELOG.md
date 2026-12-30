# channels

## 0.7.3

_2026-12-30_

### Patch Changes

- 8841156: Build views from Prompt Studio's components.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.
- 155080b: Show the sender’s Slack display name on messages and replies in Supervisor Activity when available.

## 0.7.2

_2026-12-26_

### Patch Changes

- 0720fbb: Resume pending Slack conversations after an extension reload, restart or connection loss without repeating accepted Supervisor requests.
- 771a0d2: Keep Slack mentions queued when a harness reload interrupts Supervisor workspace setup. Recheck a busy provider before restarting the Slack connection.

## 0.7.1

_2026-12-23_

### Patch Changes

- e5e7765: Report stalled gateways offline so Channels can restart delivery before queued alerts expire.

## 0.7.0

_2026-12-21_

### Minor Changes

- c6ba297: Install Slack separately alongside Channels and reconnect the same Slack app to keep saved routes, permissions and thread history. Supervisor can now continue conversations from other channel providers.
- 26b018e: Show opening and final messages automatically and let active requests post updates to Activity and approved Slack destinations.
- c4a42b4: Attach screenshots and files directly to Slack answers and mid-run posts. The post command now returns a Slack receipt or reports a delivery error. Threaded file posts also return a message timestamp for reactions when Slack supplies one. Grant the bot `files:read` and `files:write` and reinstall the existing app.
- b0447c3: Show 👀 until Supervisor replies and let agents add or remove bot reactions in their Slack thread.

### Patch Changes

- 3f87cb4: Edit each Slack channel’s settings in a single column, save or reset changes together and use the pencil to update tokens with a disconnect warning.

## 0.6.1

_2026-12-19_

### Patch Changes

- ab3fa53: Document Slack message and reply limits in the Channels skill.
- 18e2f98: Retry temporary Slack file lookup and download failures so images can reach the agent, and distinguish failed retries from rate limits.
- e5aa048: Slack threads wait for extensions to finish reloading instead of retrying Supervisor twice a second.

## 0.6.0

_2026-12-19_

### Minor Changes

- b808220: A Slack reply sent while the agent is working reaches it right away and joins the running request, so the thread gets one answer.

### Patch Changes

- c169b51: A connected Slack workspace with nothing to send now checks for work every few seconds instead of twice a second, so it no longer keeps Prompt Studio busy while idle. New messages and replies still go out at once.
- 85eedff: Show `pst` in extension help and examples and preserve earlier resource links in sessions and channels.
- 235439d: Reserve automated Slack posts in Supervisor channels for routine alerts while keeping thread replies and owner tests available.
- 04fd1d8: Keep Slack replies shared with the channel in their original thread and explain missing file permissions, oversized messages and unanswered mentions.
- a863394: Answer Slack thread replies to task updates in Supervisor and guide Supervisor to write short Slack and Activity updates with one bullet per work item and descriptive links.
- c907ecb: New Slack sources default to Mentions and follow-ups. Allowed users can continue a thread without mentioning the app again. Existing sources keep their saved setting.

## 0.5.1

_2026-12-18_

### Patch Changes

- 25908a0: Slack replies turn Prompt Studio ticket links into `pst://` links that open the desktop app at the ticket, instead of relative links Slack cannot open.

## 0.5.0

_2026-12-17_

### Minor Changes

- 8fab69d: Show a working status in Slack threads while Channels handles requests, with an eyes reaction when status is unavailable.
- 1a837bc: Save a Slack source to use Supervisor and receive routine alerts. Verified project tasks can send to saved Slack destinations without separate delivery grants.

### Patch Changes

- 1536073: Finish a confirmed multipart or streamed Slack reply even when the session no longer shows its final answer.
- d3ab191: Show a Slack delivery as uncertain when Slack accepted it but saving the result failed, instead of leaving it sending until the gateway restarts. It is never posted again.
- 3e2528e: Enter, replace and remove credentials in the extension’s own settings. The host manages the saved values without a separate Environment access page.
- 3a1492a: Keep Slack and approved Supervisor replies running on the assigned device when Cloud sync is unavailable or the project folder is briefly missing. Turning Slack off still keeps it off, and task reviews, history cleanup and profile deletion still require a local project.
- 3e2528e: Save Slack sources directly from Add source or Edit source. Only allow new sources when Slack is connected and ready to receive messages. Extensions can explicitly use a Settings form submission to confirm their own action. When owner verification is unavailable, direct users to the desktop app.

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
