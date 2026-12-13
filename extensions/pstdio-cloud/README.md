# Prompt Studio Cloud

Open **Settings → Cloud → Cloud settings** to manage your account and project sync. The **Prompt Studio Cloud** extension supplies Cloud controls and **Teams** in this group. On hosts with built-in Cloud controls, the extension supplies advanced Teams administration and leaves account, devices and sync with the host.

Cloud syncs a project's `.pstdio` folder: notes, boards and other extension data.
Other files in the project folder, such as source code, stay on each device and are
never uploaded. `node_modules`, `.git`, `.DS_Store` and `Thumbs.db` never sync, even
inside `.pstdio`.

Turn on the [Teams flag](../../documentation/guides/features/0017-settings.md#feature-flags) to show **Teams** under **Cloud** and enable team account selection, project creation, and project sharing in Cloud settings and the project picker.
Open **Settings → Cloud → Teams** and choose a team in the header. Create or join a team from the **…** menu. Owners can invite people from the header and remove members or offer ownership from a member row. Team actions retains invitation revocation and ownership acceptance/cancellation. Members can leave from **…**.

Enable the separate **Managed Extensions** flag to see the policy tab. It starts off. Hiding the tab leaves existing policies in force. The **Members**, **Projects** and **Managed Extensions** tabs use searchable tables. Search expands from its icon in the tab tray. Each project row opens **Manage members**, a compact searchable resource modal. Revoking access still requires confirmation. Team role and project membership stay independent; authorized members retain the existing project-access controls.

In **Managed Extensions**, owners select an installed tool from the current project. Its verified package becomes required in the team's projects. The row menu can publish the current project's version as an update. Releasing a requirement keeps existing copies. Policy writes retain the current selection fence and source-instance checks.

Presentation states are in `src/team-settings.canvas.tsx`, export `TeamManagement`. It renders the production UI through a synthetic local account bridge. No host requests or real records are used.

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
