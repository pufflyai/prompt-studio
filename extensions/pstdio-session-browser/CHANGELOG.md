# pstdio-session-browser

## 0.8.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.
- 133c19e: Sessions can suggest a reply when the agent finishes. Turn on **Suggest replies** in Sessions settings and choose the model. The suggestion appears in the empty chat input and Space fills it in.

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.
- 072b093: Open the Sessions widget faster by preparing recent and pinned sessions before the first click and loading older pins together.
- 487095f: Opening a ticket or a workspace keeps the project navigation in place. A ticket's files, requests, workspaces and sessions are in its Properties panel, where the properties are a group you can collapse. A workspace lists its sessions with its related resources. Creating, renaming and deleting in Workspaces use the app's own dialogs. A session's related resources have no button while there are none.

## 0.7.2

_2026-12-26_

### Patch Changes

- f62b372: Show a clock or bot in Sessions when automation or another agent started the conversation.
- b305722: Keep completed preview tours closed and failed views recoverable, keep dragged items solid and in line with their list while the others slide aside, and keep fixed tree rows still during drag and drop. Navigation groups, status widgets, project tabs and tools make room without covering each other. Carry a whole panel under the pointer while its neighbors slide aside, and put Navigation, Main and Side in any order from left to right. Edit queued messages directly in the chat input. Project mode now opens former bottom tabs in Side.

## 0.7.1

_2026-12-23_

### Patch Changes

- 19235c5: Add an experimental Sessions status-bar widget behind the Sessions widget flag. It lists pinned and recent sessions with New session in its header, opens sessions in the Side panel, and lets you drag a session onto Main or panel tabs. G S opens it while the flag is on.

## 0.7.0

_2026-12-23_

### Minor Changes

- 1579838: Put pinned sessions in your own order by dragging them above or below each other, and drag a pinned session out of Pinned to unpin it.

### Patch Changes

- 34ac756: Open new sessions without the "Could not load this view" error in Related resources.
- d7aee2d: Session search results and `#` references list sessions by title, without the session nickname.

## 0.6.7

_2026-12-19_

### Patch Changes

- 5f80acd: Refresh the Session Browser archive to include the updated session recovery test fixture. Session behavior is unchanged.

## 0.6.6

_2026-12-18_

### Patch Changes

- e295583: Group linked resources in sessions and tickets by type so tickets, pull requests and CI runs each have their own collapsible heading.
  Show the same current session status icons on links as in the Sessions view.
- 85eedff: Show `pst` in extension help and examples and preserve earlier resource links in sessions and channels.
- ef5ad52: Drag pinned sessions back to history and keep list spacing stable when pinning or unpinning.
- 40b622e: Show session nicknames beside titles and find sessions by nickname in resource searches.

  Keep resource labels readable in new session titles.

## 0.6.5

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.6.4

_2026-12-14_

### Patch Changes

- a68d085: Hide the response indicator when Claude has finished replying and background tasks are still running.

## 0.6.3

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.6.2

_2026-12-12_

### Patch Changes

- 7e19318: Show queue merges and reorders immediately, accept another drag while a change saves, and refresh only the queue after an edit. Claude follow-ups reuse the cached model catalog without probing the CLI again.
  When a send is unconfirmed, keep the text in the composer and let people resume sending from the conversation.
- e89ec3c: Report unseen conversation activity to the Sessions navigation entry, including activity beyond the first page.
- 9ef9e9e: Keep conversation controls read-only until source execution availability is confirmed.

## 0.6.1

_2026-12-08_

### Patch Changes

- 51a4e71: Keep conversation updates live across follow-ups while native command controls and workspace details load independently.

## 0.6.0

_2026-12-03_

### Minor Changes

- 6a283e3: Move quota readings and history from Sessions into an expandable Agent Quotas status-bar popover. The readout follows the harness of the active session and stays stable as harnesses switch. The popover opens on the current harness and can show all harnesses with the current one first, or chart one harness at a time.

### Patch Changes

- 06966e0: Label the chat interrupt button consistently across conversations.
- 9be4dd8: Conversations stay readable while Cloud is still syncing another device's session, instead of showing "Could not refresh conversation".

## 0.5.0

_2026-11-30_

### Minor Changes

- eacfba7: Contribute Ask agent to editor selection actions and open a fresh unsent draft with the selected passage as context.
- eacfba7: Build a custom Home from hosted theme-aware ideas or ask an agent for project-specific suggestions, see quotas in project navigation, open Social radar sections as peer tabs, comment on selected text in tickets, follow resource links in Side, and default supported harnesses to Medium reasoning.

  Project Timeline starts hidden in Planner. You can show it from the sidebar’s **Hide/show items** menu.

  Add tags from the top of Ticket tags and find new tags there. Reset clears unsaved tags and inline edits.

### Patch Changes

- fbb8d7c: Preserve current native command controls when unrelated conversation metadata refreshes.
- 86c7f30: Pin sessions by dragging them to Pinned in the sidebar.
- 1a031fd: Keep saved conversations readable when an agent CLI is missing or its connection closes.
- 8840bde: Release session metadata observers through their cancellation signal, avoiding unhandled promise rejections when views close while observation setup is pending.

## 0.4.0

_2026-11-29_

### Minor Changes

- d151f9a: Recognize saved conversations by a short, stable nickname on tab hover and copy it from the session menu.

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- fb5e669: Link agent conversations started from an extension upgrade review so the user can load the reply into that review.
- e78df2f: Keep unsent session drafts in the browser while sending messages to the session's owning device. Preserve existing saved drafts and accepted native input when upgrading.
- ccbd7bd: Keep conversations refreshing after sending a message by reading session updates from the conversation watcher.
- b571ea5: Keep the Sessions list loaded when switching conversations in Main.
- 5f93203: Keep one unsent draft per conversation, without restore prompts. Sessions no longer recovers drafts saved by older releases.
- b546a6f: A native command that fails after it started goes back in the composer again, ahead of anything typed since. Only the invoking retained native owner can receive or consume that failed input. Its failure stays visible in the conversation.

## 0.3.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- cca9b29: Wait for supervisor quota resets and optionally restart limit-stopped conversations after a 15-second buffer, using durable delayed automation.
- f22e64b: Show new conversation activity consistently across rows and tabs after the person views the exact reply or question.

### Patch Changes

- 0f351e0: Add Copy session ID to session actions so session references can be shared with other agents.
- cca9b29: Keep background task lifecycle notices out of conversations, preserve OpenCode question choices and replies, and wait for harness readiness before sending an answer.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- de66f90: Hide session workspace information when Workspaces is unavailable and refresh open conversations when tools change.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- 468076b: Move resource pages between panels, keep resource creation in the receiving tabs, open resource links as Side previews, and unify Main page and tab headers.
- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- 7a29611: Configure an ordinary project default page and public resource openers; let tools own workspace presentation and remove the alpha presentation aliases.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.
- 7bfcc34: Show the running indicator beside active sessions in the navigation panel.
- 3979b1a: Show the command an agent wants to run when it asks for approval.
- 9694ebd: Define live session icons once on resource references and refresh them across Workbench.
- 226fbff: Record the next backend CPU spike with recent CPU profiles, database origins and timings, and chat encoding measurements in one bounded local export. Preserve completed recording windows if the backend is interrupted.

## 0.2.0

_2026-11-12_

### Minor Changes

- 96415ed: Keep existing workspace/device selection, readiness, diff and existing-session opening in the native workspace hub. Preserve global workspace creation outside the session composer.

### Patch Changes

- a505761: Keep session date headings aligned with latest activity so duplicate rows cannot overlap or linger across navigation panels.
- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- 91b6eed: Install Sessions and Workspaces once per host user so they are available across that user's projects.
- 96415ed: Keep initial session controls query-owned instead of persisting an unresolved blank harness as a selected setting.
- 96415ed: Keep forking beside individual messages rather than in the session dropdown, and allow the generic Side-panel bubble to open without the Sessions provider.

  Preserve Main command-palette session status colors and offer local message forks without preemptive harness capability gating; drafts and remote sessions do not expose fork.

  Apply installed navigation trees' default node expansion using provider-scoped IDs, while preserving later user collapse choices.

- 3283189: Say when the agent is waiting for a reply while its background tasks keep running, and name those tasks.
- aed3de1: Load older sessions automatically while scrolling and keep date headings continuous across pages.
- 96415ed: Provide native session browsing and composition in pages and shared Side panels through an independently installed Sessions extension. Keep recent date groups and use the shared SDK message reducer without installing UI rendering dependencies in the backend provider.

  Cancel the Sessions live subscription when a refresh fails so its retained resources are released.

  Show workspace session rows by default when opening a workspace.
