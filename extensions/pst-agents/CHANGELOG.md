# agents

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
