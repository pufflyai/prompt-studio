# Prompt Studio Cloud

Cloud sign-in, sync, recovery, devices and the status widget are built into the host.
Open **Settings → Cloud → Cloud settings** to manage them, including before opening
a local project. The optional **Prompt Studio Cloud** extension supplies **Teams**
in the same Cloud group. Its legacy account and status contributions remain available
on older compatible hosts; a core-Cloud host replaces them with its built-in controls. Older independently
installed extension versions keep Cloud management until their project-grant controls
are available in the consolidated Teams interface.

Cloud syncs a project's `.pstdio` folder: notes, boards and other extension data.
Other files in the project folder, such as source code, stay on each device and are
never uploaded. `node_modules`, `.git`, `.DS_Store` and `Thumbs.db` never sync, even
inside `.pstdio`.

Settings groups **Cloud settings** and **Teams** under **Cloud**.
Open **Settings → Cloud → Teams → Members** to create or join a team, inspect its members, and invite
someone with a single-use desktop code. Owners remove members through the row's
trash action. Joining does not grant project access; assigned project members manage
access from **Teams → Projects**. Team actions include ownership transfer and
leaving a team.

In **Settings → Cloud → Teams → Managed extensions**, the owner selects an installed tool from the
current project. Its verified package becomes required in every authorized team
project and on newly joined devices. Members see the policy read-only. Clear the
checkbox to restore ordinary control while keeping the tool installed. To update a
required tool, install the replacement in a personal project, then select that version
in its Managed extensions settings. Team policy applies to the team's
projects; personal projects remain independent.

The **Projects** tab lists the selected team’s projects. Expand **Project access** to
manage who can edit a project. Team owners can choose **Create project** to open a
new project for that team when Cloud access is enabled. Switching tabs keeps the
selected team.

These settings require host extension API 0.6.0 and its supporting published SDK.
Production presentation states are in `src/team-settings.canvas.tsx`; the Canvas uses
synthetic people and policy and makes no account changes.

See the [Cloud sync guide](../../documentation/guides/concepts/0007-cloud-sync.md) for sign-in, status and project controls.

Accounts without early access stay signed in and see **Coming soon**. **Offline**
means the connection is lost; **Local** means this project does not sync.

This extension uses the public account APIs and events. It does not implement
synchronization, encryption, device credentials, or VM provisioning. Sign-in progress
comes from the native account owner's `loginAttempt`; no extension setting duplicates
its request identity. Status and sign-in progress use events, without polling.

PS-1071 supplies the host/SDK prerequisite. Local development can link that SDK;
production adoption requires its actual compatible published host and SDK.

Design: `extensions/canvas/src/canvases/cloud.canvas.tsx`.

Source/file details: `src/sync-activity.canvas.tsx` → `DownloadDetails`.
It uses synthetic data and the production activity component. Details separate file
transfers from internal records and allow retrying one source after cancellation drains.
Source activity and scoped retry use the published SDK/UI pair
`0.47.1-nightly.20261113030235` and require a host supporting extension API 0.4.1.

Network loss shows **Connection lost** before sign-in or account-loading status, including signed-out clients. Reconnecting restores the current account and project status.
