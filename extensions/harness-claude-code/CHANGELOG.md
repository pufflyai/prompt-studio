# harness-claude-code

## 0.50.0

_2026-12-30_

### Minor Changes

- 133c19e: Sessions can suggest a reply when the agent finishes. Turn on **Suggest replies** in Sessions settings and choose the model. The suggestion appears in the empty chat input and Space fills it in.

### Patch Changes

- 1a2c7fe: Preserve Claude Code answers and error messages on Windows when the prompt process has already exited.

## 0.49.2

_2026-12-26_

### Patch Changes

- 7168aee: Allow more time for Claude Code and OpenCode quota checks and keep native OpenCode budgets when the Go lookup times out.

## 0.49.1

_2026-12-22_

### Patch Changes

- 6ee3cea: Update Claude Code to 2.1.355 and show model versions for aliases such as Opus 5.6.

## 0.49.0

_2026-12-16_

### Minor Changes

- 1e11623: Discover Claude Code commands and skills in the selected workspace before the first message.

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.48.5

_2026-12-13_

### Patch Changes

- 2e36f91: Refresh standalone dependency locks with security fixes.
- 2269198: Update the bundled Claude Code CLI to 2.1.341.
- 7e19318: Claude follow-ups reuse the cached model catalog without probing the CLI again.

## 0.48.4

_2026-12-08_

### Patch Changes

- 216732f: Find the installed private Claude Code executable even if the harness checked for it before it became available.

## 0.48.3

_2026-12-03_

### Patch Changes

- 04abea2: Keep Claude conversations from repeating and overlapping messages when a background task or subagent reports back while Claude is still replying, and keep messages typed mid-reply that Claude saved as text blocks.

## 0.48.2

_2026-11-30_

### Patch Changes

- 40ced53: Show the named models from Claude Code in the picker and bundle Claude Code 2.1.332.
- eacfba7: Build a custom Home from hosted theme-aware ideas or ask an agent for project-specific suggestions, see quotas in project navigation, open Social radar sections as peer tabs, comment on selected text in tickets, follow resource links in Side, and default supported harnesses to Medium reasoning.

  Project Timeline starts hidden in Planner. You can show it from the sidebar’s **Hide/show items** menu.

  Add tags from the top of Ticket tags and find new tags there. Reset clears unsaved tags and inline edits.

## 0.48.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- d3bec14: Find the private CLI on first use after upgrading an existing profile, even when workspace setup already started the harness worker.
- fadc095: Restore private CLI discovery for prebuilt Codex, Claude Code, and OpenCode harnesses on demand.
- 962fa6d: Update i18next and Claude Code to patched releases and require Claude Code 2.1.251 or newer.

## 0.48.0

_2026-11-21_

### Minor Changes

- cca9b29: Wait for supervisor quota resets and optionally restart limit-stopped conversations after a 15-second buffer, using durable delayed automation.

### Patch Changes

- d5cb4bf: Ask for tool approval in Claude Code's planning mode from a session's first message, on hosts that pass the approval channel when a session starts.
- cca9b29: Keep background task lifecycle notices out of conversations, preserve OpenCode question choices and replies, and wait for harness readiness before sending an answer.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.

## 0.47.0

_2026-11-12_

### Minor Changes

- 8e68cbf: Support independent conversation forks through a selected agent reply without starting a model turn.

### Patch Changes

- 0ccad35: Tell Claude when an approval times out instead of reporting that the person rejected the tool.
- 3283189: Report a turn that ends while Claude's background tasks keep running, so replies reach Claude right away instead of waiting for the tasks to finish.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- 2c9fdc9: Prevent overlapping Claude chat messages after skill history recovery and follow-up runs.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- b6975d0: Inspect native agent quotas through extension commands and show available quotas on Home with saved usage history from period start, full-width single charts or side-by-side windows with legends, automatic refresh, forecasts, and harness selection with names and icons. Bound Claude quota process-tree cleanup and keep OpenCode budget histories separate from Go windows.
- ea3ad77: Bound native tool-result retention and publish only changed conversation messages.

## 0.46.0

_2026-10-31_

### Minor Changes

- d309109: Install private native CLIs, prefer existing installations, and offer provider sign-in inside Prompt Studio.
- 4eeef83: Declare and verify supported extension API baselines for independently published core extensions.
- 22ccce1: Allow live corrections in active Claude sessions with acknowledged delivery and recoverable history.

### Patch Changes

- 8d64cf1: Show Claude plan approval in the live question flow and continue after explicit approval.
- 5e25e20: Accept extension API 0.3, which refuses storage records over 256 KiB and commits over 4 MiB.

## 0.45.0

_2026-10-22_

## 0.44.0

_2026-10-18_

### Patch Changes

- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

## 0.42.0

_2026-10-10_

### Minor Changes

- 924aba6: Support native commands, planning controls, and live Codex goal updates while retaining app-server sessions.

### Patch Changes

- 0c30940: Accept Codex 0.157.0, Claude Code 2.1.203 and OpenCode 1.0.175 and newer, and explain why an older or broken CLI is unavailable.
- 355984a: Respect harness process environments and Windows wrappers, validate CLI versions, and bound availability and model-listing version probes.

## 0.41.0

_2026-10-08_

### Patch Changes

- 8542b56: Let Claude Code ask the person a question in the chat form and continue the same run with the answer or Skip.
- f130437: Rewrite the extension READMEs and Planner docs for the new Docs tab on prompt.studio.
- c9d4d97: Show agent failures as errors, format ticket dates in the browser, use Project folder consistently, and remove the faulty Lab page.

## 0.40.0

_2026-10-02_

### Patch Changes

- 49a535c: Keep Claude Code running while it waits for its own background task, and report the result when the task ends.

## 0.39.0

_2026-09-30_

### Minor Changes

- 266e1fd: Declare the extension API as the caret range `^0.1.0` instead of a list of alpha versions.

### Patch Changes

- 0732e62: List Opus once in the Claude Code model picker when the Claude CLI reports both its default model and Opus.

## 0.38.0

_2026-09-29_

## 0.37.0

_2026-09-29_

### Patch Changes

- 9ef96aa: Declare compatibility with explicit navigation and resource removal on extension API alpha.14.
- c0dff06: Match thinking-level icons to planner priority colors and use a flame for Max.

## 0.36.1

_2026-09-28_

### Patch Changes

- a4f8c23: Ship a lockfile so installs download only runtime dependencies.

## 0.36.0

_2026-09-28_

### Patch Changes

- 42a6b1b: Declare conversation recovery and view dependencies for the next host API.
- 6efb4bf: Stop positional OpenCode message ids from moving a removed turn's attachments to another turn, and complete the host API alpha.12 migration.
- ccbf130: Require the SDK release that provides conversation recovery and view data events.

## 0.35.0

_2026-09-26_

### Patch Changes

- ffe4aa8: Fix native desktop runtime lifetime, extension loading and refresh, live table menus, and harness paths; defer diff and chart loading to speed up startup.

## 0.4.5

_2026-09-26_

### Patch Changes

- 20276db: Use consistent level bars for agent effort and default priorities while preserving customized tags during setup.

## 0.4.4

_2026-09-25_

### Patch Changes

- 659348b: Keep Claude and Codex sessions alive during quiet work and drain stderr to prevent process stalls.
- Updated internal dependencies: `@pstdio/sdk@0.25.0`

## 0.4.3

_2026-09-14_

### Patch Changes

- a4fa9de: Align extension Bun type definitions to 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`

## 0.4.2

_2026-09-10_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.24.0`

## 0.4.1

_2026-09-09_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.23.0`

## 0.4.0

_2026-09-07_

### Minor Changes

- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.

### Patch Changes

- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- 3bd3d7e: Support running pstdio from a source checkout on Windows: `.cmd` command wrappers, safe resolution and cmd.exe argument escaping for npm `.cmd`/`.bat`/`.ps1` shims, copied (not symlinked) extension files in the runtime cache, and hidden console windows.
- Updated internal dependencies: `@pstdio/sdk@0.22.0`

## 0.3.9

_2026-08-27_

### Patch Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- 40e4fd6: Add provider-backed workspace creation.
- 545d925: Pass command and middleware parameters as the second handler argument across the extension API.
- 545d925: Add stable workbench views and migrate extension navigation.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.
- Updated internal dependencies: `@pstdio/sdk@0.21.0`

## 0.3.8

_2026-08-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.20.0`

## 0.3.7

_2026-08-24_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.19.0`

## 0.3.6

_2026-08-21_

### Patch Changes

- de6a77b: Version the extension API as `1.0.0-alpha.1` and refuse extensions that declare a different version or a range.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.
- Updated internal dependencies: `@pstdio/sdk@0.18.0`

## 0.3.5

_2026-08-13_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.17.0`

## 0.3.4

_2026-07-28_

### Patch Changes

- 3acfedb: Add configurable harness run parameters, dynamic provider-qualified model catalogs with model-specific thinking levels, concrete model defaults, and isolated dev seeding.
- Updated internal dependencies: `@pstdio/sdk@0.16.0`

## 0.3.3

_2026-07-09_

### Patch Changes

- ab0193c: Rename bundled core extensions to Prompt Studio labels and stabilize provision hooks.
- Updated internal dependencies: `@pstdio/sdk@0.15.0`

## 0.3.2

_2026-06-28_

### Patch Changes

- bdc672b: Stamp `createdAt` on initial user messages so Codex and Claude Code chat UIs show timestamps for user turns.
- Updated internal dependencies: `@pstdio/sdk@0.14.0`

## 0.3.1

_2026-06-23_

### Patch Changes

- 0ca1dca: Add prototype session attachments across CLI, dashboard, API queueing, and harness dispatch.
- 7a0f4e1: Fix chat session chrome and modal overlay regressions.
- Updated internal dependencies: `@pstdio/sdk@0.13.2`

## 0.3.0

_2026-06-14_

### Minor Changes

- 989ffbe: Declare the harness skills layout (.claude/skills for Claude Code, .agents/skills for OpenCode and Codex) so the host installs project skills per harness.

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.13.0`

## 0.2.0

_2026-06-11_

### Minor Changes

- bb253f4: New extension contributing the Claude Code agent harness (session start/resume, transcript-backed message history, approvals, model listing).

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.12.0`
