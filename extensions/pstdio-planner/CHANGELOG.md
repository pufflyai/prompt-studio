# pstdio-planner

## 0.53.1

_2027-01-02_

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.53.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.
- 487095f: Opening a ticket or a workspace keeps the project navigation in place. A ticket's files, requests, workspaces and sessions are in its Properties panel, where the properties are a group you can collapse. A workspace lists its sessions with its related resources. Creating, renaming and deleting in Workspaces use the app's own dialogs. A session's related resources have no button while there are none.

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.

## 0.52.1

_2026-12-23_

### Patch Changes

- 936e458: Show the ticket ID and title in new implementation session names.
- dc68b66: Adversarial reviews and the implement-ticket skill now keep review findings from requiring new UI or new or changed SDK, API or extension contracts that the ticket does not ask for. Such findings go to the user as follow-up decisions.

## 0.52.0

_2026-12-18_

### Minor Changes

- 464eb73: Show parent tickets in an optional swimlane and select a parent to filter the board to its direct sub-tickets.

### Patch Changes

- ee0f671: Clarify when agents can merge benchmark repairs and when human review and merge are required.
- e295583: Group linked resources in sessions and tickets by type so tickets, pull requests and CI runs each have their own collapsible heading.
  Show the same current session status icons on links as in the Sessions view.
- 40b622e: Find an exact ticket shorthand even when many other tickets mention it in their titles.

  Keep showing matching tickets as the reference picker scrolls.

- d5831e2: Show recently updated tickets first when browsing resources.
- 85eedff: Show `pst` in extension help and examples and preserve earlier resource links in sessions and channels.

## 0.51.0

_2026-12-16_

### Minor Changes

- ee00e53: Remove the Project Timeline page, its saved views, keyboard shortcut and agent gates. Milestones stay: set them on tickets, filter and group by them, and manage them in Milestones settings.

### Patch Changes

- 320ddf3: Use shared settings controls for Cloud deployment and team preferences. Open Planner workflow settings first and keep fields managed by that editor out of the generated form.
- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.50.2

_2026-12-14_

### Patch Changes

- baa3f9d: Remove references to the retired Reports extension from the bundled Planner guide.

## 0.50.1

_2026-12-13_

### Patch Changes

- 0bff08c: Keep collection titles visible when badges overflow, reveal clipped navigation labels, and open existing Planner tickets in Side.
- e7cb127: Complete first-party extension translation catalogs, including Swedish.
- 03abd4d: Add help to Planner workflow settings, align the reviewer model picker, and default the automation limit to eight tickets. Planner uses Done, Blocked, In Progress, and In Review for new workflow configurations.
- 765c2e3: Open Supervisor in the project navigation to reply in a thread, edit instructions, manage memories, schedule routines, and approve Channels destinations. Show ticket changes alongside the conversation.

## 0.50.0

_2026-12-12_

### Minor Changes

- 897e624: Run adversarial reviews in their own session with the Runtime default or a selected provider and model, and retry a disconnected code review with the model it was started with.
- da0bbfe: Start ticket work with `pst pstdio.planner start-work --ticket <ticket>`. It always starts, uses a Git worktree when the project folder can host one and otherwise the project folder, refuses the project folder while another session runs there, and returns warnings for unfinished prerequisites and open requests. Hand-ins and reviews are now Activity entries on the ticket, and opening or closing a request adds an Activity entry too. Auto Build, run-attempt, run-review, next-tickets and the attempt, review-thread, stack and delivery commands are removed; earlier attempts become one summary change entry per ticket on first open. Mark done on merge and the Status after merge selection are removed: agents and people set ticket status. The target branch setting is now free text.

### Patch Changes

- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.

## 0.49.3

_2026-12-08_

### Patch Changes

- 8528434: Preserve the accessible name of the Auto Build activity popover.
- e33cb73: List only the sessions Auto Build started in its activity popover, and show that its slot count includes manual implementations.
- 561fb15: Remove one image attachment from a ticket with `pst pstdio.planner detach-ticket-file --id <ticket> --file <name>`.
- 32a6d06: Associate replayed workspace merges with the revision Git actually merged so a newer attempt does not move to Done.
- 8649898: Add `record-delivery` so a dependency that was rebased and merged locally counts as delivered, and dependent stacks stop replaying its old branch.
- 414a16e: Follow repository rules that require an independent review or a ready PR before handing off a ticket.

## 0.49.2

_2026-12-03_

### Patch Changes

- ff68389: Create feature tracks and milestones with Mod+Enter.
- 9661489: Show a static Cloud sync indicator, reopen closed tabs from their panel, and group the Planner timeline by ordinary ticket tags while keeping milestone settings. Conversation errors fill the message width and remain visible without a dismiss action.
- 1af0a8f: Keep existing tickets visible and editable while their owning device migrates them to record storage.

## 0.49.1

_2026-11-30_

### Patch Changes

- 6ac0cb4: Direct implementation agents to use equipped cloud workspaces as their primary test environment.
- a96c8eb: Skip blocker relationship checks for tickets without a blocked status or reason when summarizing large Timelines.
- 8aeb288: Show Timeline moves as soon as tickets are dropped and add track and milestone creation to Project Planner settings.
- 8aeb288: Refresh the Planner Timeline automatically if a ticket move interrupts a read.
- 6fb6e5e: Start loading an extension panel’s JavaScript while its webview connects.

  Serve published panel assets while dependency fingerprinting and replacement builds run in the background.

  Use Bun’s resolved browser inputs to reduce first-time preparation for source-backed panels.

  Reduce repeated relationship checks and metadata reads when a bundled Planner panel opens.

  Load Planner request and Auto Build dialogs on interaction, and avoid rereading saved-view schemas for ticket windows.

  Reuse declared webview entries across a panel’s chunks while retaining source admission and per-request publication checks.

- eacfba7: Open ticket Properties ahead of Activity by default while retaining the other menus.
- eacfba7: Build a custom Home from hosted theme-aware ideas or ask an agent for project-specific suggestions, see quotas in project navigation, open Social radar sections as peer tabs, comment on selected text in tickets, follow resource links in Side, and default supported harnesses to Medium reasoning.

  Project Timeline starts hidden in Planner. You can show it from the sidebar’s **Hide/show items** menu.

  Add tags from the top of Ticket tags and find new tags there. Reset clears unsaved tags and inline edits.

## 0.49.0

_2026-11-29_

### Minor Changes

- 4444cbf: Keep ticket boards, opening, edits, Timeline and bulk actions bounded as projects grow. Skip hidden relationship badges and unnecessary cleanup jobs, and reconcile bulk actions once after saving.

  The `list-tickets` and `read-tickets` command results now use `{ tickets, total, cursor, revision }` pages instead of arrays. Scripts must read `tickets` and follow non-null cursors with the same filters. Pages default to 100 tickets; stale continuations require restarting the listing.

### Patch Changes

- 0ea67fc: Confirm dashboard ticket deletions by canonical ID and run their cleanup and change hooks in the background. Queue workspace cleanup for dashboard archives and release the ticket-order lock before move notifications. Serve full filter counts independently of card pages.
- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- 8ea199b: Prefer configured cloud test workspaces and app previews during implementation.
- fff48a5: Move Project Timeline Auto Build into its contributed page header and open its controls in a host dialog, preserving shared compact styling and resource context.
- 0ea67fc: Queue overlapping Planner board moves so rapid drops can all save.
- 7afa556: Make session cleanup reads reliable, expose conversation exports and Planner template provenance and reset, and document failure-preserving CLI pipelines.
- 68646d4: Keep Notes rename and Planner launch recovery attached to their original resource and preserve confirmed results after a missed response.
- fe4214a: Browse Planner in 50-card pages with indexed ordering, exact column counts and indexed child lookups.
- b171fb5: Keep the Tickets board loading when a project update changes its data during an initial read.
- 4444cbf: Prepare Planner indexes once per storage handle, avoid resumption reads for tickets without attempts, and preserve activity history for inline property edits.
- 4d0c65e: Open the first Timeline page after initializing its execution prefix, while retaining exact global totals and dependency flags. Keep milestone and track visibility with the page snapshot and read tag definitions once.
- 4444cbf: Preserve pending ticket order when moving or creating Timeline tickets before the Timeline has been opened. Skip dependency delivery history reads when no completed dependency has a pull request to inspect, and avoid repeated attempt queries for unstarted Auto Build candidates.

  Serialize first-use Timeline placement initialization across concurrent readers and writers, preserving batch order and allowing queued initialization to recover after a rejected write.

  Keep first-page ticket reads coherent through successive synchronization revisions, including display-name enrichment, and stop restarting when the command is canceled.

  Keep earlier unanswered Auto Build requests accessible after a later page empties, include ticket workers beyond the first page of live sessions, and reject gate reviews for archived tickets.

  Resolve dependency-only blockers through legacy current shorthand links as well as IDs, while preserving shared-alias ambiguity and global blocker counts.

- 4c4b384: Open new tickets directly from the create response.
- 4444cbf: Keep Timeline position and zoom while adjacent ticket windows load, and allow panning through horizontal and compact plans.
- e75e68a: Keep Timeline display settings closed after a pointer click so view changes can be saved.
- 0ea67fc: Count Planner filter options across the full matching ticket set and preview ticket deletion immediately after confirmation.

## 0.48.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- 1743980: Import up to 1,000 tickets in one command with `import-tickets`, including their parents, dependencies and links. Planner now keeps tickets as records instead of in a deprecated storage collection; existing tickets move once, with their text history and order.
- 7a29611: Configure an ordinary project default page and public resource openers; let tools own workspace presentation and remove the alpha presentation aliases.
- e4c5f68: Use resource Activity for ticket history, note discussion, implementation and review handoffs, while preserving historical report references and evidence.
- 72d3dc2: Link reusable GitHub pull request resources to tickets while preserving delivery and repair automation.
- 33a1d31: Add Cleanup board to review stale ticket statuses and blocked reasons with an editable prompt that preserves ongoing sessions.

### Patch Changes

- 6df8aac: Clarify committed-candidate validation, reuse of unchanged passing checks, and refreshing skills with a compatible installed host.
- 50919bf: Run Planner attempts in existing project folders without requiring Git, with extension-owned attempt identity and extension-first implementation guidance.
- b7c28cd: Show the original local date and time on Needs Attention request cards.
- 2598580: Group linked ticket resources by type and keep ticket attention controls off attached files.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- 1170295: Run all eight fixed performance workloads on Linux x64, Apple Silicon Mac and Windows x64, and reject incomplete evidence. Leave benchmark PRs for human review and merge.
- ddd4641: Import tickets several times faster by reading the tag list once per import instead of once per ticket.
- cd05536: Let the session asked to resume a ticket continue in its existing workspace, consulting another implementer only when that ticket is already active elsewhere.
- 2598580: Keep labeled unavailable resources visible in ticket navigation and match resource type headings to Workspaces with localized labels for known kinds.
- 5d0ac4d: Open ticket boards without retrying legacy pull request imports for every ticket when the GitHub extension is disabled.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- 468076b: Move resource pages between panels, keep resource creation in the receiving tabs, open resource links as Side previews, and unify Main page and tab headers.
- 0579164: Open large ticket boards with fewer indexed storage queries while preserving ticket order and card details.
- 9617f2c: Read current status, tag and milestone fields for saved ticket views without loading every ticket.
- c396e07: Use publisher-qualified commands when cleaning up the Planner board.
- cca9b29: Wait for supervisor quota resets and optionally restart limit-stopped conversations after a 15-second buffer, using durable delayed automation.
- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- 4c477e5: Allow the ticket's Needs attention view to read its retained review-request query.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.
- addc361: Show only explicitly linked workspaces on tickets and hide empty workspace sections.
- f64fda8: Open ticket content directly without waiting for review requests.
- ff28280: Keep ticket opening, bulk archival, ordering, dependency checks, linked history, and recovery bounded with scoped indexes and saves, without loading complete ticket collections.

## 0.47.0

_2026-11-12_

### Minor Changes

- 9ce305f: Keep review request text to 80 words with supporting document links and rename the creation command to request-review.
- 429ade4: Keep ticket order consistent across offline moves using core order positions.

### Patch Changes

- 039ce6c: Restore useful technical proposals with reviewable API shapes, schemas, and design handoffs.
- ee368ab: Open workspace files, linked workspaces and workspace creation through the bundled Workspaces provider while preserving contextual ticket navigation and existing host links.
- fd5af30: Pin React and React DOM to exactly 19.2.4 in extension manifests and lockfiles.
- 96415ed: Preserve independent offline ticket tag choices and make concurrent single/multi conversions editable.
- 96415ed: Install the Sessions provider by default and use its public navigation refs, preserving legacy URLs and saved panels through the same native renderer.
- dd1529d: Open timeline tickets in an unpinned side-panel preview while keeping the planner visible and the selected ticket outlined.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- ebdce53: Use public shared-text providers for Notes and Planner while preserving titles and stable source identity.
- 9f1605d: Close menus and popovers when their trigger is clicked again, including Auto Build activity, tab context menus, and controls with custom IDs.
- ea8ca3f: Clarify command palette names and groups, fill missing icons, and show assigned shortcut sequences.

  Raise the compiled core binary limit to 280 MB.

- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- a24082b: Let ticket designs hand off through a proposal folder on the default branch as well as a pushed branch and commit.
- 619dd42: Keep project files from opening a session preview and refresh the timeline immediately when returning after ticket creation.
- 4967762: Keep concurrent offline tag additions visible when another device changes a tag between single and multiple selections.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- d9b4eaa: Hide linked-resource badges that have no saved label instead of showing their opaque id.
- 5a5d21b: Open review decisions from Auto Build and timeline attention indicators, show progress by status, defer Auto Build wakes while worker capacity is full, and let eligible blocked work be investigated.
- 8184397: Derive ticket titles from the current shared body when reading tickets.
- 5022989: Keep document saving silent, ticket properties compact, and long dropdown values contained; hide empty review links.
- 8bd04d8: Resume managed work manually when its previous workspace is unavailable.
- c7a8149: Unify settings layouts, keep save and reset actions in the header, and protect unsaved settings when navigating or closing. Align Planner status and tag editors, group workflow and automation settings, and show visible loading skeletons.
- b2fec01: Use the shared icon and title popover header in Performance and Auto Build, without a redundant close button.
- 2d0cff8: Keep the project timeline from pinning the CPU: each ticket card loads its context-menu actions once and reloads them only when you use the card after a change, instead of every card reloading them after every workbench change.
- e31eb66: Auto Build skips starting an attempt when this device's workspace limit is full and checks live capacity on the next dispatch. Sessions in an already active workspace can share its slot, while Planner's ticket concurrency setting stays unchanged.
- 3bfc96b: Show ticket-linked workspaces, artifacts, and other resources in one badge list with owner navigation and unavailable states.

## 0.46.0

_2026-10-31_

### Minor Changes

- 4eeef83: Declare and verify supported extension API baselines for independently published core extensions.
- 9057d87: Offer reusable browser panel views while keeping Tickets and Timeline pages tabless.
- 2ff78f4: Add shared keyboard actions and contextual targets across core extensions and repository tools, with G R for Scribble navigation.
- 389553b: Remember Timeline milestone visibility and collapsed tracks and milestones per project.
- 2ff78f4: Add one default shortcut per resource creation and navigation action through existing UI flows.
- 4eeef83: Keep extension files in the full-ID `.pstdio/extension-storage/pstdio.<name>/` folder; earlier name-only folders are not read.
- 1051151: Stop a paused Auto Build run and cancel all linked sessions and queued follow-ups.
- 53a2847: Pause and resume the same Auto Build run and keep review requests and activity controls accessible in a scrolling popover.
- d2d73b8: Let agents maintain Planner progress and configure Auto Build with explicit statuses, safe revisions, and execution recovery.
- 9931aa2: Store ticket file bodies as ticket-scoped blobs instead of inside the ticket record, so large files no longer slow down or bloat ticket storage.
- fa849fd: Keep both tag changes when two devices edit the same ticket, with one value for each single-select tag.

### Patch Changes

- 3d7f576: Save Auto Build settings and supervisor resets atomically with published storage APIs.
- cc847d7: Open Needs attention beside Tickets and Timeline while preserving display choices.
- b5d3e2c: Require canvas design updates before tickets add or change UI.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- 2b48d68: Resolve attempt bases without rebuilding workspace creation options.
- 9894f51: Resolve ticket links with summary-only ancestor state and one read per ancestor.
- d54da21: Keep the ticket page's tabbed Main so its Properties menu shows again; only the Tickets list is tabless.
- 8e004ed: Let the Auto Build canvas example keep its own pause, resume and stop state, and theme Planner canvases from their own preview.
- f874480: Hide command-controlled harness fields in run options and explain when to explore another implementation variant.
- 4bd155d: Refresh open ticket views after saving local ticket edits.
- 06a74ed: Keep ticket saves fast in large projects by no longer reading every ticket after each change.
- 5e25e20: Accept extension API 0.3, which refuses storage records over 256 KiB and commits over 4 MiB.
- d2d73b8: Configure Auto Build with ticket filters, show colored status indicators and completion, use native workflow settings, and reuse owned workspaces for corrections.
- d2d73b8: Configure Auto Build in one modal, show activity and waiting reasons in a popover, and share editable ticket cards with saved Timeline display options, and use request bubbles instead of a duplicate attention flag.
- 13f7b30: Read ticket numbers from core and keep old number aliases working.
- b86f345: Declare ticket navigation structure and board page targets before content requests, and scope ticket history reads to related sessions.
- 4cc9445: Remove obsolete board drag settings from Planner and Extension Lab.
- 16d0979: Use core record IDs in Planner, Reports, Notes and Artifacts and preserve stable migration imports.

## 0.45.0

_2026-10-22_

### Minor Changes

- 7f07c31: Open the latest linked session as an unpinned Side tab when a ticket opens.
- 51d5449: Shorten ticket planning, preserve screenshots, and answer or revise review requests in Needs attention with linked counts and file breadcrumbs.

### Patch Changes

- eb272ba: Run Planner storage cleanups once so opening large boards does not repeat writes.
- c649ff3: Save Planner drops once and update only changed ticket positions.
- 037e267: Start review conversations only when the person chooses Open session.
- 6e8b719: Open ticket draft and saved document paths in Planner through resource-owned handlers.
- e98ea94: Fix filtered milestone forecasts and review counts, recover interrupted Planner writes automatically, and reduce Auto Build startup checks.
- 1f3d64e: Let Planner and Reports migrate their own legacy templates with public storage helpers, and remove the template migration from core.
- 2b4c5ae: Exit inactive Auto Build checks early and limit scheduled wakes to the current supervisor's dispatched work.
- c2807ac: Load tickets by ID without waiting for editor modules or reloading hidden boards.
- 2f7efac: Bound concurrent workspace deletion and session writes, and fetch only the session summaries needed by Planner badges to reduce bulk archive CPU spikes.

## 0.44.0

_2026-10-18_

### Minor Changes

- 8fe8702: Query current work, verify Done dependency commits and combine independent stacks, let implementation owners reconcile Git conflicts and repair existing workspaces before resuming, derive dependency waiting without stale text blockers, keep Tickets and Project Timeline views independent, reflect stopped workers and pending input in managed ticket statuses, show complexity-weighted milestone ETA, navigate the timeline with map-style pan and pinch gestures, and align supervisor wake checks and dispatch with the requested work scope while using short follow-ups and keeping unchanged active work asleep until progress stalls for an hour.

### Patch Changes

- eb26d78: Keep the timeline at the bottom while newly mounted ticket cards settle to their measured heights.
- 62858a9: Move Planner sessions, workflow settings, board declarations, and the shared filter to the published replacement APIs.
- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.
- 452aeb8: Package Planner's shared filter with its declared runtime dependencies.
- 28e81d6: Start a fresh Auto Build supervisor after stopping.
- fd40e73: Rename Planner to Project Planner and group ticket status and tag settings with a status icon.
- 77fa5d8: Write ticket and PR titles that say what gets better for people instead of naming the code change.
- d5acfdd: Refresh Planner's bundled filter control with the list row tooltip fix.
- ea4a560: Regenerate the shared filter control after resource menu updates.
- 191998c: Link Planner skills to the public docs and record waiting on other tickets with depends_on.
- 5fc8f1d: Keep saved Auto Build failures in the status popover instead of repeating them in the timeline and restart form.
- 9dc2c52: Return seeded ticket tags in their configured order when the project already has tags.
- 9354c6a: Repair dependency readiness and workspace recovery, reduce Timeline startup work, and keep its controls visible with a skeleton while loading.
- d175262: Deprecate Auto Build candidates and attempt state flags in favor of current Planner guards.

## 0.43.1

_2026-10-13_

### Patch Changes

- 18bc9e9: Refresh Planner's bundled filter control with the shared scrollbar changes.

## 0.43.0

_2026-10-12_

### Minor Changes

- 55e486d: Coordinate Auto Build through a prompted supervisor with inline ignore filters, review-aware dependency stacking, activity dots, capacity, and session controls.
- c4c3913: Answer Planner review requests with `review --request-id`: tasks and decisions share one request list across tickets, the timeline, chat, and the CLI, and Review Needed stays on until every open request is settled. This replaces `resolve-human-request` and fixes handoffs that failed when they started a new chat.
- f0b78fc: Keep ticket drafts and attachments, remember the selected create action, align modal controls, preserve filter pickers, and keep settings Save controls visible.
- 55e486d: Add Auto build to fill available ticket slots and record stuck-agent requests for human review.
- c4c3913: Add Planner timeline with shared filters and ticket forms, status and review icons, sticky track names, anchored menus, and one live extension view per frame.

### Patch Changes

- 55e486d: Rename the timeline to Project Timeline and match Auto build to the compact toolbar controls.
- 67f599d: Rename Ticket timeline to Project Timeline in navigation and documentation.
- 8bb636a: Keep Tickets working when Track is not usable by the timeline, block single-select changes that would hide values, show only the filtered tracks, and draw curved dependency arrows.
- c866750: Make human review indicators and launch readiness follow actionable requests.
- 33dd233: Show Project Timeline drop targets as soft surfaces, stop the blue focus ring while dragging, and remove Prerequisites from timeline ticket creation.

## 0.42.0

_2026-10-10_

### Minor Changes

- ad6d9bd: Open saved Planner documents through stable links.

### Patch Changes

- c7713f3: Show assigned shortcuts under extension names, add main navigation and creation defaults with matching command palette hints, let idle navigation labels use the space released by hidden actions, and avoid unused schema snapshot extraction at startup.

## 0.41.0

_2026-10-08_

### Patch Changes

- f130437: Rewrite the extension READMEs and Planner docs for the new Docs tab on prompt.studio.
- 242bc5c: Add configurable UX refinement prototypes and publish optional Artifacts with header search.
- 42d62b5: Delete unused ticket workspaces, mark tickets done on merge, and replace workspace archiving with deletion.
- 913c1c2: The tickets board loads archived tickets when a view's filter rule names the archive state, such as `archived is-none-of active`.
- 7b1d280: Move the Planner's implementation settings onto its extension page with a dropdown for the default target branch, list Ticket tags above Danger zone, and return `[{ branch }]` rows from `pst pstdio-planner implementation-targets`.
- c9d4d97: Show agent failures as errors, format ticket dates in the browser, use Project folder consistently, and remove the faulty Lab page.
- 61bfc4f: Decide whether a ticket can start from its dependencies alone, and show why Run attempt cannot start a ticket in the dialog.
- 558ea66: Restore session navigation resource menus and keyboard menu activation.
- 0a558d6: Correct ticket archive filter labels and show both active and archived tickets when the filter is removed.

## 0.40.0

_2026-10-02_

### Patch Changes

- 930499a: Add the Open tickets command to the Planner command palette.

## 0.39.0

_2026-09-30_

### Minor Changes

- 266e1fd: Declare the extension API as the caret range `^0.1.0` instead of a list of alpha versions.
- e367ed1: Restore archived tickets with `pst tickets unarchive` or the Unarchive action in the ticket header; ticket menus offer Archive only on active tickets and Unarchive only on archived ones.

### Patch Changes

- 017dd2c: Publish board refresh events after tag and option changes.
- e367ed1: Translated ticket menus show "Archive" instead of "Archive all" for the single-ticket archive action.
- db7d5fb: Let Run attempt choose the workspace type and base branch again, like Create workspace; the `base` param moved into `workspace`.
- cee29e1: Validate workspace provider params before creating environments.

## 0.38.0

_2026-09-29_

### Patch Changes

- a08f886: Show the workspace name on ticket workspace badges, so the default workspace reads as the project folder name instead of "default".

## 0.37.0

_2026-09-29_

### Patch Changes

- 9ef96aa: Declare compatibility with explicit navigation and resource removal on extension API alpha.14.

## 0.36.1

_2026-09-28_

### Patch Changes

- a4f8c23: Ship a lockfile so installs download only runtime dependencies.
- d54b7aa: The implement-ticket skill now writes PR descriptions with the repository PR template.

## 0.36.0

_2026-09-28_

### Minor Changes

- 75b1992: Link tickets to shared workspaces and sessions from the CLI.

### Patch Changes

- 42a6b1b: Declare conversation recovery and view dependencies for the next host API.
- 8a924d0: Use workspace APIs for project files, notes, reports, and ticket workflows.
- 6efb4bf: Stop positional OpenCode message ids from moving a removed turn's attachments to another turn, and complete the host API alpha.12 migration.
- ccbf130: Require the SDK release that provides conversation recovery and view data events.

## 0.35.0

_2026-09-26_

### Minor Changes

- 539bf21: Add project settings for adversarial reviews, draft PRs, and remote target branches with reusable ticket links.

### Patch Changes

- 539bf21: Tell implement-ticket agents to use a Prompt Studio workspace when asked for a worktree.
- 4f52f42: Restore queued prompts and root workspaces, resolve default extensions at the host release, and report active workspace sessions and runtime work correctly.

## 0.15.1

_2026-09-26_

### Patch Changes

- 20276db: Use consistent level bars for agent effort and default priorities while preserving customized tags during setup.

## 0.15.0

_2026-09-25_

### Minor Changes

- e869009: add dependency flags to ticket create and update, and reject dependency cycles in updates and draft saves

### Patch Changes

- fbb0c3e: Adopt explicit handler navigation and resource removal reporting in first-party extensions.
- Updated internal dependencies: `@pstdio/ui@0.26.0`, `@pstdio/sdk@0.25.0`

## 0.14.1

_2026-09-14_

### Patch Changes

- a4fa9de: Align extension Bun type definitions to 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`, `@pstdio/ui@0.25.0`

## 0.14.0

_2026-09-10_

### Minor Changes

- 7d7d794: Allocate extension resource identities and restore mutation events, queue recovery, and webview reuse.

### Patch Changes

- 7d7d794: Refresh open Planner views after tickets are updated through the CLI or API.
- Updated internal dependencies: `@pstdio/ui@0.24.2`, `@pstdio/sdk@0.24.0`

## 0.13.3

_2026-09-09_

### Patch Changes

- 07a641c: Keep the ticket context when opening workspace files, block sending a message without a model, merge harness run defaults into the default model setting, and return to the ticket body when the open ticket file is deleted.
- Updated internal dependencies: `@pstdio/ui@0.24.1`

## 0.13.2

_2026-09-09_

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.24.0`, `@pstdio/sdk@0.23.0`

## 0.13.1

_2026-09-08_

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.23.0`, `@pstdio/sdk@0.22.1`

## 0.13.0

_2026-09-07_

### Minor Changes

- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 19ee208: Make grouped collection displays and board rules extension-owned instead of workspace and status special cases.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.

### Patch Changes

- 99d8075: Fix Planner property controls and honor declared ticket file selection.
- 99d8075: Use the component icon for ticket detail breadcrumbs.
- 2ac2e6a: Render extension-owned template and resource parameters as modal dropdowns.
- 99d8075: Fix page panel closing and explicit navigation; validate public extension examples and authoring guidance.
- 99d8075: Rename the planner handoff flag to Review Needed with a gray bell icon and update existing flags.
- 99d8075: Replace hybrid pages with separate static and resource pages, explicit parents, and panels that follow the selected resource when closing tabs.
- 99d8075: Replace the placement lifecycle flags with one explicit model: static items declare `presence`, resource bindings require `cardinality` and own their Add panel `add` action, page slots use `openOn: "page-resource"`, keybindings execute navigation `action` values, and region size policy moves to mode and host `regionSettings`.
- 41e1e8f: Show resource actions on tree rows while preserving file selection and workspace permissions.
- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- 8e003d4: Replace the Ticket board settings panel with state commands on each ticket status
- 99d8075: Unify Core and extension view authoring, compose Sidenav placements as vertical sections, move Lab and Tickets onto canonical page navigation, hide template settings without a provider, keep new tabs at the right edge, and render one tab status glyph.
- Updated internal dependencies: `@pstdio/sdk@0.22.0`, `@pstdio/ui@0.22.0`

## 0.12.0

_2026-08-27_

### Minor Changes

- f29a3c6: Expose planner status and tag settings updates through pst.
- d7a5b16: Move template content and editing workflows from core into owning extensions.
- d7a5b16: Move ticket templates and mutating command metadata into Planner.

### Patch Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- 40e4fd6: Add provider-backed workspace creation.
- fb063d3: Remove the expected revision and manual review options from the run review command.
- 545d925: Pass command and middleware parameters as the second handler argument across the extension API.
- 545d925: Add stable workbench views and migrate extension navigation.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.
- Updated internal dependencies: `@pstdio/sdk@0.21.0`, `@pstdio/ui@0.21.0`

## 0.11.2

_2026-08-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.20.0`

## 0.11.1

_2026-08-24_

### Patch Changes

- 0c95890: Hide internal base guards from Run attempt.
- Updated internal dependencies: `@pstdio/ui@0.20.1`, `@pstdio/sdk@0.19.0`

## 0.11.0

_2026-08-21_

### Minor Changes

- b0457fc: Add explicit event-driven refresh contracts for native extension renderers.
- fcd283d: Let panels place every native renderer through one renderer reference.
- d34a989: Add attempt-aware implementation and review workflows with immutable revision history and recovery.

### Patch Changes

- e2b8668: rewrite documentation, skills, and templates in plain technical English
- 883e31b: Add explicit row activation callbacks for data table and Kanban renderers.
- 62e813b: Keep ticket breadcrumbs in sync after creates and renames.
- de6a77b: Version the extension API as `1.0.0-alpha.1` and refuse extensions that declare a different version or a range.
- 8b7adf9: Declare Planner and Extension Lab composition with resource kinds, slots, and mode recipes, and move the Lab status bar to a typed status item
- 8b7adf9: Open the Tickets browse-root resource from the planner tree item
- 7cb9939: Replace renderer-owned command bindings with private callbacks.
- 8b7adf9: Preserve editable file drafts, focus, and revision-aware refreshes across save and recovery.
- 4dc237f: Share renderer invocation context contracts across first-party renderers.
- fcd283d: Restore the Tickets breadcrumb root and let tree items opt out of the Extensions group with `group: null`.
- 054f954: Add an archive-state filter to the ticket board.
- 7c538c9: Unify extension navigation targets and placement strategies.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.
- Updated internal dependencies: `@pstdio/sdk@0.18.0`, `@pstdio/ui@0.20.0`

## 0.10.0

_2026-08-13_

### Minor Changes

- 5e57bf7: Let extensions contribute their own settings sections through a `settingsSections` contribution that panels opt into with `section`, and group the planner's Ticket status and Ticket tags panels under a Planner section; adopt status ring and level bar glyphs as the default status and tag icons
- 5e57bf7: Rebuild the tag editor as flat hairline rows with a combined colour/icon swatch, an appearance popover carrying status ring and level bar glyphs from the new prompt-studio-icons font, inline renaming of tag definitions, a shared segmented control, and one header save bar per settings screen that marks unsaved edits and offers Reset
- b4daee0: Add explicit, non-overwriting change request and review report workflows with no default report template.

### Patch Changes

- 0cfd2c8: Persist Side Panel tabs, presentation, session selection, and chat drafts while showing ticket workspace sessions.
- f924ca2: Show the created-at date in the ticket properties panel next to the updated-at date
- 6603da2: Show the latest workspace session status on ticket cards and open that session in the Side Panel from the workspace badge indicator
- 78e3af9: Keep first-party extension UI dependencies aligned with the host UI package
- Updated internal dependencies: `@pstdio/sdk@0.17.0`, `@pstdio/ui@0.19.0`

## 0.9.0

_2026-08-04_

### Minor Changes

- 135aaf4: Show ticket ancestry and add immediate-parent filtering

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.18.0`

## 0.8.0

_2026-07-28_

### Minor Changes

- fdec3b2: Derive ticket and workspace breadcrumbs from canonical hierarchy edges with atomic linked-resource history.
- 43a57b9: Rename the data renderer API to kanban renderer and adopt the saved-view Kanban design.
- da4ea62: Keep global collections persistent and show selected-resource trees in the Sidenav
- 336b8be: Place resource actions beside rows and selected breadcrumbs
- da4ea62: Rename Sidebar to Sidenav and add persistent Sidenav visibility and ordering
- d5455b0: Render create forms from the full param vocabulary and the resource's own editable attributes: add markdown and files field types, localize field and chrome copy, and reject unsupported param types instead of dropping them.
- b4b601b: Unify Workbench panel authoring, presentation, navigation, and persistence APIs
- 2cd0050: Extract planner automation into a repository extension and derive work activity from live sessions.
- 9c5337a: formalize extension roles and persist project-scoped workbench navigation

### Patch Changes

- 39de767: Restore ticket interactions and settings, add renderer-owned create forms, and refresh local extension modes.
- f0c6bbf: Fix OpenCode skill status guidance and interactive question responses
- 73bc10c: Preserve mode-owned layouts while switching panels without resetting project chrome.
- aaf9e96: Match the canonical desktop workbench geometry and migrate layout contracts to Region terminology
- 8d7d899: Rename the default "Ready" board status to "TODO" and color it purple
- Updated internal dependencies: `@pstdio/ui@0.17.0`, `@pstdio/sdk@0.16.0`

## 0.7.0

_2026-07-09_

### Minor Changes

- bdfaf8d: Render the ticket properties panel as a native controls renderer: status and tags edit inline, while parent, dependencies, and review links show as resource tags.

### Patch Changes

- ab0193c: Rename bundled core extensions to Prompt Studio labels and stabilize provision hooks.
- 1597b7c: Add workspace reports for agent handoff artifacts.
- fb92ea5: Persist planner archive-all ticket updates before linked workspace cleanup, and report cleanup failures via a persistent notification so a failed cascade no longer rejects the archive command.
- dcd55b6: Make Knip dependency and export checks actionable
- 51d5a3f: Remove the workspace-level artifact directory from the implement-ticket skill guidance.
- 879312c: Add a React xterm.js terminal surface (shipped as `@pstdio/ui/terminal`): a high-level `<Terminal />` component plus a lower-level `useTerminalSession` hook for advanced webviews, consuming the `terminal.session` bridge surface.

  Update planner extension button variants for the current Chakra UI recipe surface.

- Updated internal dependencies: `@pstdio/ui@0.16.0`, `@pstdio/sdk@0.15.0`

## 0.6.0

_2026-06-28_

### Minor Changes

- aec472d: Add durable notification center and inbox workflows.

### Patch Changes

- aec472d: Fix notification review actions, extension attribution, and merge completion handling.
- 21d7d58: Allow tree views to opt into host header and footer rows.
- 56fd893: Keep ticket sidebar files and workspaces fixed.
- 56fd893: Show the open ticket's anchored sessions (Refine ticket, Break into sub-tickets, Run attempt) in a new Sessions section of the ticket-mode sidebar, opening each in the floating session panel
- 21d7d58: Ticket sidebar: render empty Files, Workspaces, and Sessions sections as disabled icon-bearing placeholder rows.
- 56fd893: Drop the `default-` prefix from seeded ticket status ids (`backlog`, `ready`, `in-progress`, `blocked`, `in-review`, `done`) so the raw status id reads cleanly for API and LLM consumers
- 149410f: Differentiate single and multi-select tag controls.
- 02a9000: Point implement-ticket run proofs at workspace-level artifacts.
- Updated internal dependencies: `@pstdio/ui@0.15.0`, `@pstdio/sdk@0.14.0`

## 0.5.4

_2026-06-23_

### Patch Changes

- d2cea90: Keep refreshed resource placements self-consistent and derive planner titles from visible markdown text.
- 40c2ebb: Parse ticket frontmatter delimiters only when they appear on their own line.
- cc229d5: Persist manual ticket ordering after planner board drag-and-drop.
- b51460e: Fix `tickets save` failing with `Unknown ticket ""` when a ticket's frontmatter has an empty `parent_id`.
- 36487b3: Use outline and primary button variants instead of solid buttons.
- Updated internal dependencies: `@pstdio/ui@0.14.0`, `@pstdio/sdk@0.13.2`

## 0.5.3

_2026-06-17_

### Patch Changes

- d8383a9: Add provider-neutral review links to planner tickets.
- d8383a9: Archive all now archives every ticket in the selected planner column.
- Updated internal dependencies: `@pstdio/ui@0.13.0`

## 0.5.2

_2026-06-16_

### Patch Changes

- 2cbc762: Resolve archive and delete ticket actions from resource context.
- 2cbc762: Show ticket names in the planner files tree.
- 2cbc762: Refresh ticket properties when tag icons change
- 2cbc762: Prevent planner ticket breadcrumbs from looping on circular parent chains.
- 2cbc762: Fail ticket updates for unknown ticket ids.
- 2cbc762: Rewrite the planner ticket skills around the real model: tickets are planner extension resources driven by `pst tickets …` (the same commands as the dashboard board and command palette), not a "legacy CLI". Drops the false legacy/planner-resource dichotomy, makes the CLI the primary path with the `write`/`pull` → edit → `save` draft loop, aligns the skills with the ticket templates (priority/type are tags, acceptance lives in the template), corrects the stale flags in the pstdio CLI reference, and aligns the lab skill's folder/name identity.
- 2cbc762: Nest ticket-linked workspace breadcrumbs under the planner ticket ancestry.
- 28b38cb: Let extension settings panels declare a sidebar `icon`; default to `Sliders` when omitted, and set `list-checks`/`tag` on the planner's status and tag panels.
- 42aff47: Move the workspace run review action into the overflow menu.
- 2cbc762: Fix main-left ticket workspace creation prompts.
- 42aff47: Route planner ticket details through a resource-owned sidebar mode
- 2cbc762: Fix skill SKILL.md frontmatter so `metadata` is a map; the previous sequence form was rejected by the Codex and Claude Code skill loaders.
- 2cbc762: Use circle icons for planner statuses and complexity tags.
- 42aff47: Sort planner tickets by created date by default.
- 42aff47: Sort planner tickets by created date by default.
- 2cbc762: Copy planner ticket files into newly created worktrees.
- Updated internal dependencies: `@pstdio/ui@0.12.2`, `@pstdio/sdk@0.13.1`

## 0.5.1

_2026-06-15_

### Patch Changes

- 5f60df8: Sort ticket boards by latest update by default.
- 5f60df8: Use ticket shorthands when refining planner tickets.
- 5f60df8: Fix planner ticket sidebar sections, board actions, workspace menus, placeholders, and diff badges.
- 5f60df8: Support multi-select tag changes from ticket card badges.
- Updated internal dependencies: `@pstdio/ui@0.12.1`

## 0.5.0

_2026-06-14_

### Minor Changes

- 989ffbe: Show linked workspace badges with diff totals on ticket board cards.

### Patch Changes

- 989ffbe: Fix ticket properties dependency badges and updated-at display.
- Updated internal dependencies: `@pstdio/sdk@0.13.0`, `@pstdio/ui@0.12.0`

## 0.4.0

_2026-06-11_

### Minor Changes

- fcc68a9: Grow the new-ticket editor to fill the modal, drop its border, and render attachments as removable badges with an on-click image preview.
- fcc68a9: Render ticket content with the native file renderer instead of a webview, fixing slow ticket load. The ticket stays a single navigable resource: the files tree selects the body, a ticket file, or an image attachment, and the editor swaps that document in place (Markdown, Monaco, or read-only image) while the tree and properties panel stay mounted.
- fcc68a9: Show ticket tag and status icons on cards (tinted icon instead of a colored badge background) and make those icons editable from the tag and status settings panels.

### Patch Changes

- fcc68a9: Use project shorthand when allocating planner ticket IDs
- fcc68a9: Render read-only param editor values as property rows.
- fcc68a9: Add a default "Complexity" ticket tag (Simple/Moderate/Complex).
- fcc68a9: Move planner-owned translations into the planner extension and capitalize Harness terminology.
- fcc68a9: Drop the shorthand prefix from ticket card titles and label the file rename dialog's confirm button "Save".
- fcc68a9: Run attempt always starts a session; remove the optional start-session toggle.
- fcc68a9: Preserve ticket file extensions when renaming ticket files.
- fcc68a9: Carry ticket metadata on ticket-linked workspace resources so opening a workspace from a ticket nests its breadcrumb under Tickets / Ticket / Workspace.
- fcc68a9: Add a create workspace action to ticket Workspaces sections and start that section expanded.
- fcc68a9: Show ticket Workspaces empty states and reopen default tree sections when ticket views start.
- fcc68a9: Default newly added planner statuses to non-creatable.
- 0eb5c57: Make TagSettingsPanel host-controlled so planner extension views own React Query loading, saving, and cache invalidation.
- Updated internal dependencies: `@pstdio/sdk@0.12.0`, `@pstdio/ui@0.11.0`

## 0.3.0

_2026-06-09_

### Minor Changes

- d37d82b: Add the ticket draft workflow (`write`/`save`/`pull`/`files`), `implement`, `update-when-attempt-status`, and workspace/worktree listing as planner extension commands backed by extension storage and the host file/session/workspace primitives. Registered with `tickets …` CLI aliases (dormant until core dispatch is made generic).
- 6de1f50: Merge core planning extensions into pstdio-planner and rename worktree setup.
- 6de1f50: Add command-backed extension tree renderer contributions.
- d37d82b: Move a ticket into the in-progress column automatically when a session starts for its workspace (new `session.started` hook). Best-effort and idempotent — a ticket already in progress, a missing ticket, or a project without an in-progress column is left untouched.
- 6de1f50: Split shared pstdio skills into a dedicated default extension.
- e887758: Tickets: add multiple editable files per ticket, shown in a Files tree in the main-left panel beside the editor (create/delete/select, with file selection coordinated over the extension command feed), and make the per-status board actions (create ticket / drag in / drag out / archive all) configurable from the ticket status settings. `TagSettingsPanel` now forwards `actionOptions`/`actionsColumnLabel` to the underlying editor.
- ca7222b: Make the planner extension own ticket storage, board rendering, CRUD actions, create modal, markdown editor, status settings, tags, and detail properties.
- e887758: Render ticket properties in the workbench right sidepanel with the properties editor, edit tags there, and derive the ticket title from the start of the body instead of a separate input. Give default tags real icons, render them in the create modal and properties panel, and make the create-ticket modal shorter.
- ca7222b: Add ticketless and default workspace flows, workspace status automation settings, worktree setup helpers, and CLI/API create and delete support.

### Patch Changes

- 6de1f50: Add explicit extension command palette contributions
- e887758: Polish the create ticket modal editor, tag selector flow, and hosted modal sizing.
- 6f35233: Update bundled skills and prompts for pst command usage and extension ticket workflows.
- 6f35233: Add prompted rename actions for planner ticket files.
- ca7222b: Fix file picker cancellation and autosave flush ordering
- 900909c: Archiving a ticket now archives its workspaces; setting a workspace status no longer re-runs its automation when unchanged; status/tag reorder and a real workspace-status default persist; and ticket links are derived from generic resource anchors.
- 6f35233: Update planner default ticket statuses and board display properties.
- 8891110: Restore planner ticket workspace creation, bulk ticket reads, review automation failures, status caches, and image attachments.
- 0fcf801: Show ticket-linked workspaces in the ticket sidebar, sort them by latest workspace activity, and make file/image selection explicit
- 6f35233: Add a command palette resource provider API: extensions contribute dynamic, searchable palette results via a queryCommand instead of static command entries.
- 6de1f50: Use ticket shorthands in run attempt prompts from ticket row actions.
- ca7222b: Use the generic tag editor in settings panels
- e887758: Use the component icon for ticket resources.
- 0fcf801: feat(PS-35): render parent/depends-on as resolvable ticket links in the properties panel; add a read-only image-attachment preview in ticket mode (PS-36)
- 900909c: Show the ticket icon for tickets listed in the command palette.
- e887758: Expose ticket run, refine, and breakdown actions from ticket board row menus.
- 8891110: Remove legacy backend ticket tables and restore planner-owned ticket workflow automation.
- ca7222b: Fix workspace visibility, ticket creation, and settings panel regressions
- 900909c: Use ticket shorthands in planner ticket commands
- 900909c: Preserve workspace context for header/session actions and expose session resources to extensions.
- Updated internal dependencies: `@pstdio/sdk@0.11.0`, `@pstdio/ui@0.10.0`

## 0.2.0

_2026-06-01_

### Minor Changes

- f6ec9d8: Add the core tickets extension with bundled ticket skills and templates.
- f6ec9d8: Replace the legacy project-local automation system with an extension platform: user/repo extension discovery and load scopes, first-class extension settings, extension-provided mode layouts, host-owned workbench target attachments and header actions, hot reload, and SDK workbench/ticket APIs.

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.10.0`
