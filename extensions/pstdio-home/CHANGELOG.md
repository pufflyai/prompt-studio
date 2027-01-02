# pstdio-home

## 0.4.6

_2027-01-02_

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.4.5

_2026-12-30_

### Patch Changes

- 8841156: Build views from Prompt Studio's components.
- 008183c: Use the same version of the shared UI components as the other extensions.

## 0.4.4

_2026-12-23_

### Patch Changes

- 19235c5: Add an experimental Sessions status-bar widget behind the Sessions widget flag. It lists pinned and recent sessions with New session in its header, opens sessions in the Side panel, and lets you drag a session onto Main or panel tabs. G S opens it while the flag is on.

## 0.4.3

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.4.2

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.4.1

_2026-12-03_

### Patch Changes

- c8e795e: Keep quota history in Agent Quotas only. Agent Quotas no longer imports quota samples from Home, and Home no longer offers a quota history command.

## 0.4.0

_2026-11-30_

### Minor Changes

- eacfba7: Build a custom Home from hosted theme-aware ideas or ask an agent for project-specific suggestions, see quotas in project navigation, open Social radar sections as peer tabs, comment on selected text in tickets, follow resource links in Side, and default supported harnesses to Medium reasoning.

  Project Timeline starts hidden in Planner. You can show it from the sidebar’s **Hide/show items** menu.

  Add tags from the top of Ticket tags and find new tags there. Reset clears unsaved tags and inline edits.

## 0.3.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.3.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.

### Patch Changes

- 62fc94e: Add an optional GitHub Copilot harness. Sessions stream text, reasoning, tool calls and token usage, resume and fork Copilot's own sessions, take steered input, route permission prompts to approvals, and load the project's Copilot instructions and skills. Home lists Copilot quotas, and plans billed by tokens show this month's token use instead.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.

## 0.2.0

_2026-11-12_

### Minor Changes

- 5c1e728: Provide the existing project Home page as a default project-local extension using public navigation, recently opened resources with session status, and setup recovery. Each project owns editable Home source under `.pstdio/extensions/pstdio-home/`; setup preserves its customizations.

### Patch Changes

- 5ae8e80: Update the About panel tagline to "A workbench for your agents."
- 8184397: Refresh Home when returning to its retained view.
- fd5af30: Pin React and React DOM to exactly 19.2.4 in extension manifests and lockfiles.
- 96415ed: Install the Sessions provider by default and use its public navigation refs, preserving legacy URLs and saved panels through the same native renderer.
- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- ee368ab: Pause Home subscriptions while hidden and reload when returning to the view.
- b6975d0: Inspect native agent quotas through extension commands and show available quotas on Home with saved usage history from period start, full-width single charts or side-by-side windows with legends, automatic refresh, forecasts, and harness selection with names and icons. Bound Claude quota process-tree cleanup and keep OpenCode budget histories separate from Go windows.
