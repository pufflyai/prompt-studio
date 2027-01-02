# agents

## 0.9.0

_2027-01-02_

### Minor Changes

- 808263d: Edit Supervisor memories in a dialog, group them by category and date added, and see when each memory was last edited.

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.8.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.
- e611134: Read long Supervisor messages in full from Activity. Choose Show full message below a shortened message to expand it in place.
- 1a18a6c: See a message in Supervisor Activity as soon as you send it, and keep writing while it is delivered. A message that cannot be sent stays in its conversation with the reason, and you can retry or edit it.
- 0b3e110: See the tickets, sessions, previews and other resources linked to each conversation in Supervisor Activity, and open them beside it.
- 2516dcc: New Supervisors include a Monday review that suggests updates to memories and instructions in Activity for your approval. Existing Supervisors can add a Monday routine with the weekly schedule.

### Patch Changes

- 3b9e04f: Keep your reply in view when Planner changes load below it in Supervisor Activity.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.
- 155080b: Show the sender’s Slack display name on messages and replies in Supervisor Activity when available.
- 0bcbe96: Show Planner changes between Supervisor conversations, collapse long threads and keep upcoming actions and composer controls aligned.
- ee48de4: Keep Supervisor Activity threads in the order they started when one of them gets a reply.

## 0.7.1

_2026-12-26_

### Patch Changes

- 0720fbb: Resume pending Slack conversations after an extension reload, restart or connection loss without repeating accepted Supervisor requests.
- f62b372: See and cancel upcoming one-time wakes alongside routines in Supervisor Activity. Remove revision labels from the prompt editor.
  Ask Supervisor to write Activity updates directly in Markdown and name each session after its task with the `supervisor: ` prefix.
- 771a0d2: Keep Slack mentions queued when a harness reload interrupts Supervisor workspace setup. Recheck a busy provider before restarting the Slack connection.

## 0.7.0

_2026-12-23_

### Minor Changes

- 26b018e: Show opening and final messages automatically and let active requests post updates to Activity and approved Slack destinations.

### Patch Changes

- c6ba297: Install Slack separately alongside Channels and reconnect the same Slack app to keep saved routes, permissions and thread history. Supervisor can now continue conversations from other channel providers.
- 54f5170: Open sessions from Supervisor Activity in a side panel so the feed stays visible.
- 60a7772: Fix a startup error that prevented Supervisor Activity from opening.
- 1a89007: Open Supervisor Activity directly with project defaults. New profiles opened this way start with scheduled checks paused.

  Send a new message or reply to another conversation in Supervisor Activity while Supervisor is still working. It starts or continues its own session instead of failing with "This agent already has an active request". Routines and scheduled wakes still wait for running work. Error messages in Supervisor no longer show internal error names.

- 59a7c3c: A scheduled Supervisor wake that comes due during another Supervisor request now retries every 5 minutes, for up to about two hours, instead of failing. It still stops right away when an earlier run needs a person to resolve it.

## 0.6.0

_2026-12-19_

### Minor Changes

- b808220: A Supervisor thread continued from Slack sends the new message into the running turn instead of queueing it.

### Patch Changes

- a863394: Answer Slack thread replies to task updates in Supervisor and guide Supervisor to write short Slack and Activity updates with one bullet per work item and descriptive links.
- 4b17207: Show user messages and their direct replies from Activity, linked sessions and Slack in Supervisor Activity.
- 4b17207: Keep loading older Supervisor activity and routines when new updates invalidate a page cursor.
- 47aad64: New Supervisors start ready tickets, pick up stopped handoffs, schedule wakes instead of waiting, keep holds narrow and confirm their updates were delivered.

## 0.5.1

_2026-12-18_

### Patch Changes

- 25908a0: Open ticket and page links in Supervisor replies inside Prompt Studio, including links to another project. Links that cannot open show a message in Activity.

## 0.5.0

_2026-12-17_

### Minor Changes

- 1a837bc: Save a Slack source to use Supervisor and receive routine alerts. Verified project tasks can send to saved Slack destinations without separate delivery grants.
- af7c985: Remove the 2,200-character limit on Supervisor project memory, and remove memory proposals, learning reviews and the Reflect action.
- 4d3b4ef: Delete Supervisor routines while keeping past tasks in Activity and open Supervisor directly from setup.

### Patch Changes

- 3a1492a: Keep Slack and approved Supervisor replies running on the assigned device when Cloud sync is unavailable or the project folder is briefly missing. Turning Slack off still keeps it off, and task reviews, history cleanup and profile deletion still require a local project.
- 3e2528e: Use any installed agent for Supervisor sessions, scheduled routines and approved Slack threads.
- e963cec: Queue Supervisor replies in the active thread and let people send again while Activity refreshes.
- a8e544b: Open Supervisor Activity before long conversations finish loading and keep the composer available during refreshes.

## 0.4.0

_2026-12-16_

### Minor Changes

- e7de2f9: Continue Slack alert threads in the Supervisor session that sent the alert and show Supervisor how to find earlier conversations.

## 0.3.0

_2026-12-16_

### Minor Changes

- de0104e: Lead Supervisor replies with one clear decision and schedule one-time wakes for follow-up topics.
- 8a9d439: Pass files shared in Slack to Supervisor along with the message.

### Patch Changes

- 167bafc: New Supervisors open replies to channel messages with a short plan before they start working.
- cd23000: Support the Prompt Studio 0.7 extension API.
- 2324d95: Show Slack reply and alert setup separately and let owners approve Supervisor alerts by choosing a routine and destination.
- cfa2ed8: Keep approved Slack channels working after you edit Supervisor Instructions, memory or configuration. Earlier approvals start working again without renewal, and new Slack threads use the current Instructions and memory.
- 3186116: Supervisor delegates implementation, checks the project every four hours on new setups and keeps up to eight runs of each routine in one session.

## 0.2.3

_2026-12-15_

### Patch Changes

- Give new Supervisors linked milestone updates, ticket-based assignment and safeguards for recovering stalled work and failed checks.

## 0.2.2

_2026-12-14_

### Patch Changes

- a0ebd92: Show the final session reply in Supervisor Activity when saved history cannot return it and use standard spinners throughout Supervisor.

  New Supervisors check every two hours. Activity shows the reply without the scheduled prompt. Supervisor can choose a separate Channels message when something needs attention.

## 0.2.1

_2026-12-14_

### Patch Changes

- d1fa9dc: Run Supervisor learning reviews in ordinary sessions with its configured model and keep owner approval for memory proposals.

## 0.2.0

_2026-12-13_

### Minor Changes

- 1013c99: Create persistent agents that carry approved project knowledge into new sessions across installed harnesses.
- f8ce2cd: Start new Supervisors with instructions for keeping work moving and a pausable hourly Check project status routine.
- 765c2e3: Open Supervisor in the project navigation to reply in a thread, edit instructions, manage memories, schedule routines, and approve Channels destinations. Show ticket changes alongside the conversation.

### Patch Changes

- 75c34fc: Clean retained agent history while preserving current knowledge and run snapshots, and support resumable owner deletion.
