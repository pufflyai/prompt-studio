# agents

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
