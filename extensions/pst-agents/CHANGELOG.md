# agents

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
