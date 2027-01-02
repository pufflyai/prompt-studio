# pstdio-cloud

## 0.7.2

_2027-01-02_

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.7.1

_2026-12-30_

### Patch Changes

- 008183c: Use the same version of the shared UI components as the other extensions.

## 0.7.0

_2026-12-26_

### Minor Changes

- 66f4520: Show the sign-in providers advertised by your Cloud deployment, including GitHub when enabled. Requires extension API 0.7. Hosts on API 0.6.6 can keep Cloud 0.6.1.

## 0.6.1

_2026-12-16_

### Patch Changes

- 320ddf3: Use shared settings controls for Cloud deployment and team preferences. Open Planner workflow settings first and keep fields managed by that editor out of the generated form.
- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.6.0

_2026-12-14_

### Minor Changes

- 69085f3: Choose a custom Cloud deployment in Cloud settings. Switching deployments signs out the active Cloud account on this device and lets you sign in on the selected deployment.

### Patch Changes

- e22f2a5: Hide team account selection, team project creation and project sharing in Cloud settings while Teams is off. Personal Cloud access and project sync stay available. The Managed Extensions tab requires a separate opt-in and existing policies stay in force.
- 63c0735: Keep navigation groups collapsed when revisiting a subnavigation, preload themed status widget details, and size the quota widget to the readings it has.

## 0.5.0

_2026-12-13_

### Minor Changes

- d2cafd9: Group Cloud settings and Teams together, with members, managed extensions and project access available through shared parameter editors. Load advanced membership details when requested. Keep team tabs compact, size member rows to their contents, and place administration beside the member list.

  Use a team header, separate searchable tabs and plain tables for members, projects and managed extensions. Open project membership in a searchable resource modal.

- d0e3520: Invite teammates with desktop codes, manage members in Team settings, and choose owner-managed tools for team projects. The sign-in dialog also shows the available providers with their icons.

### Patch Changes

- 05e901e: Say in Cloud settings that Cloud syncs the project's `.pstdio` folder and that other project files stay on each device.
- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.4.1

_2026-12-03_

### Patch Changes

- 9be4dd8: Cloud details scrolls as one list under a header with the Cloud settings button: account and devices first, then sync status with a progress bar. While sync work is pending, project data appears as a file tree whose rows show state as icons and expand to their latest transfers first. Sync no longer offers an unexplained Retry; only a failed project setup offers **Retry setup**.
- ff68389: Size the Cloud status icon like other status bar icons.
- 1063640: Making a project local closes the confirmation at once and shows the project as local while Cloud finishes in the background; a failure returns to the synced state with its error.
- 9661489: Show a static Cloud sync indicator, reopen closed tabs from their panel, and group the Planner timeline by ordinary ticket tags while keeping milestone settings. Conversation errors fill the message width and remain visible without a dismiss action.

## 0.4.0

_2026-11-29_

### Minor Changes

- 47c96c6: Choose Microsoft or Google from the Prompt Studio Cloud Account card.

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- 0eed063: Keep signed-in device management available before Cloud early access is enabled.

## 0.3.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.

### Patch Changes

- 2cd2f7d: Show source and file sync activity and allow safely retrying one Cloud source.
- 86bbbef: Keep sessions and navigation within reach: refresh session pins without waiting for unrelated resources, open resource and collection pages by dragging, reopen closed tabs, and preview complete shortcuts in open menus. Add project-tab settings actions, compact Cloud status, fix retained Home reads and editor toolbars, and show nonempty linked-resource groups with relationships discoverable from either end. Expose session links through a right panel menu that follows attached and floating sessions and hides when empty; keep session navigation focused on conversations and keep the Side launcher floating above Main. Deliver streaming refresh events immediately and hide empty chat attachment trays.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.

## 0.2.0

_2026-11-12_

### Minor Changes

- c4aaecb: Add Cloud status, account settings and device controls through the bundled Cloud extension.

### Patch Changes

- 49d4b5e: Use the shared UI resolver's `user-round-key` icon for Prompt Studio Cloud sign-in and update the Canvas Cloud previews.
- 8fd1a28: Restore Cloud status when a hidden panel returns while an older account read is still pending.
- fd5af30: Pin React and React DOM to exactly 19.2.4 in extension manifests and lockfiles.
- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- 706ab86: Keep Cloud and performance monitoring optional, install Workspaces through Coding setup, show Home and Onboarding as preinstalled, and remove duplicate Cloud status and settings headings.
