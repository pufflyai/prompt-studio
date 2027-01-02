# pstdio-workspaces

## 0.6.0

_2027-01-02_

### Minor Changes

- dcae332: Browse and edit project files with the separate Files extension. The Code pack includes both Files and Workspaces, and Workspaces shows its Files tab when Files is installed.

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.5.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.
- 487095f: Opening a ticket or a workspace keeps the project navigation in place. A ticket's files, requests, workspaces and sessions are in its Properties panel, where the properties are a group you can collapse. A workspace lists its sessions with its related resources. Creating, renaming and deleting in Workspaces use the app's own dialogs. A session's related resources have no button while there are none.

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- dd9ca64: Explain what the extension adds, how to install it and where to learn more.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.

## 0.4.4

_2026-12-23_

### Patch Changes

- 374b59e: Speed up file searches in large workspaces and prevent overlapping rows when expanding matching folders.

## 0.4.3

_2026-12-18_

### Patch Changes

- e295583: Group related workspace resources by type, keep their status icons and show an up-right arrow for links that open in a browser.

## 0.4.2

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.4.1

_2026-12-14_

### Patch Changes

- 80ad704: Keep the folder workspace page active when selecting a file from its Files tree.

## 0.4.0

_2026-12-13_

### Minor Changes

- 3cebf49: Show linked resources in a workspace tab using each resource owner's icon and open action.

## 0.3.4

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.3.3

_2026-12-08_

### Patch Changes

- dd072f6: Let the Git workspace provider safely remove a checkout and its source branch after a verified merge.

## 0.3.2

_2026-12-03_

### Patch Changes

- ee6e3e4: Distinguish devices with the same name and collect older workspaces under one history group per name.

## 0.3.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.3.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- 3539553: Combine Git workspace creation and file browsing in Workspaces while preserving existing checkout identities and shared enablement.
- 7a29611: Configure an ordinary project default page and public resource openers; let tools own workspace presentation and remove the alpha presentation aliases.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.

### Patch Changes

- de66f90: Hide session workspace information when Workspaces is unavailable and refresh open conversations when tools change.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- 468076b: Move resource pages between panels, keep resource creation in the receiving tabs, open resource links as Side previews, and unify Main page and tab headers.
- f28e72e: Keep file trees current, show Git-ignored entries subdued, create entries from the background menu, and use the host's native file deletion confirmation.
- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- 92fa724: Deliver the default Terminal through an installed tool, preserving workspace selection, native PTY lifetime and legacy commands and placements.

## 0.2.0

_2026-11-12_

### Minor Changes

- ee368ab: Browse project Files and workspaces from the bundled Workspaces extension. Group workspaces and their sessions by device, inspect capacity and change this device's limit, and retain scoped native file editing and lazy Git comparisons.

### Patch Changes

- fd5af30: Pin React and React DOM to exactly 19.2.4 in extension manifests and lockfiles.
- ea8ca3f: Clarify command palette names and groups, fill missing icons, and show assigned shortcut sequences.

  Raise the compiled core binary limit to 280 MB.

- 91b6eed: Install Sessions and Workspaces once per host user so they are available across that user's projects.
- 09fe379: Keep the selected workspace file when cancelling an action before its form finishes loading.
- 0389b3f: Complete workspace deletion through its Core owner without reporting a false extension ownership error.
- b3ad06a: Simplify the workspace list and device controls, and add creation to the Workspaces menu.
- e8a3b04: Make Compact ungrouped, open workspace creation and device details in modals, distinguish Files navigation, and use an optional workspace limit without unlimited usage counts.
- 11cd94a: Move device actions to context menus, use compact workspace dialogs with standard form actions, and remove Changes comparison controls.
