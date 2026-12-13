# Cloud sync

Keep project data in sync between your computers. Cloud access is available to accounts with early access.

## Sign in

Install **Prompt Studio Cloud** from **Extensions**.

Open **Settings → Cloud → Cloud settings**, or open the Cloud status item in the status bar and choose **Cloud settings**. Choose **Sign in** and finish signing in in the browser. You can close and reopen settings while sign-in is pending, or choose **Cancel sign-in** to cancel it.

If the status says **Sign in again**, open Cloud settings and sign in again. An account without early access shows **Coming soon** and does not show device or project sync controls.

## Sync a project

Open the project, then open Cloud settings from its status item. Choose **Sync with Cloud**. Wait for **Synced** before relying on another computer's copy.

The status describes this project's current state:

| Status | Meaning |
| --- | --- |
| Local | This project is not syncing. |
| Offline | The connection is lost. Local work remains available. |
| Downloading | A file is arriving from Cloud. |
| Uploading | A file is being sent to Cloud. |
| Syncing project data | Internal records or project discovery are in progress. |
| Waiting to sync | Work remains, with no active transfer. |
| Syncing | Changes are waiting to sync. |
| Synced | This device has finished its current sync work. |
| Needs attention | Open Cloud settings to check the account and project state. |

Cloud synchronizes project data used by your tools: records, documents and extension files in the project's `.pstdio` area. It never copies the rest of the project folder. File sync skips `node_modules`, `.git`, `.DS_Store` and `Thumbs.db` anywhere in a path. Keep your code in Git and push it to a Git host. See [restore project data](0006-restore-project-data.md) for local recovery points of project data.

When you open a Cloud project on another computer and choose a folder, Prompt Studio clones the project's Git remote there, or the folder starts empty. If you do not choose a folder, files go to a folder Prompt Studio manages. Nothing is restored from another computer's project folder.

Open Cloud details for **Files** and **Project data**. Files shows recent queued, active,
completed and failed transfers, their direction, available names and encrypted byte counts.
An unnamed file is labeled as such. Internal sync documents are counted separately; an
unknown total stays unknown. “No files are downloading” can appear while records are syncing.

Project data identifies each source, its pending action and last progress. Choose **Retry**
beside the waiting source to cancel its old attempt and wait for cleanup before starting
again. Other sources keep working. Local edits, received bytes and saved checkpoints stay.
Download requests with no progress for 30 seconds cancel and retry automatically. Receiving
bytes resets that interval; it is not a limit on the whole transfer's duration. Upload
counters advance when Cloud acknowledges each part. While an upload is still awaiting its
response headers, use the source's **Retry** control to recover a silent wait. It has no
automatic duration limit because the client cannot observe progress after bytes enter
the network buffer. Response bodies still have the same inactivity recovery.

## Manage devices

Cloud settings lists your devices when early access is enabled. Choose **Rename**, enter a name and choose **Save**. Choose **Remove** to remove a device from the account. The current computer is marked **This device**.

## Make a project local

In Cloud settings, choose **Make local** and confirm. Syncing stops on this device immediately. Other devices discover the change when they refresh account membership; an idle device may take up to a minute. Each device keeps its copy.

Choose **Sync with Cloud** to enable syncing again. The copies merge. Where both copies changed the same thing, one change is kept.

## Remove a device copy or delete a Cloud project

In a Cloud project's Danger zone, **Delete local version** removes this device's downloaded Prompt Studio data. Other devices keep their copies, and your selected source folder remains on disk. Prompt Studio asks for explicit acknowledgement if uploads are pending or their completion is unknown. The project stays in the picker as **Cloud only**. Open that entry and use **Download** when you want a copy on this device again.

**Delete cloud project** permanently removes the stored Cloud data, files, history, recovery data, and project encryption keys. Downloaded copies become local projects, including work done offline. A device that is offline makes that transition when it reconnects. You can follow cleanup from the picker and retry if it needs attention. A Cloud only entry disappears when cleanup finishes.

**Make local** stops syncing and preserves the option to merge with Cloud later. A permanently retired project identity cannot reconnect to Cloud.

## Create a team project

The [Teams flag](../features/0017-settings.md#feature-flags) controls the team account picker and the Cloud extension’s Teams panel. It starts off. CLI commands and existing team projects remain available.

After signing in, open **Settings → Cloud → Teams** and choose **… → Create team…**, or use `pst teams create "Studio Team"`. When Cloud early access is enabled for the team, select it in the project picker and create a project in a new folder. Your second signed-in device can select the team and open the same Cloud project. Personal projects remain available under Personal.

## Team invitations

A team owner can create a link for a verified Google email address or for a Microsoft work account using its Entra tenant ID and user object ID. Your Entra administrator can provide those IDs. Send the link to that person privately. The link expires after seven days and the owner can cancel it while it is pending. Joining lets the recipient see the team roster. The owner shares projects separately.

Open the link, sign in with the account that received it, check the team name, and select **Join team**. If a different account is signed in, the invitation lets you switch accounts. If the join response is interrupted, opening the same link again shows whether that signed-in person already joined.

An owner can remove a member, and a member can leave. The sole owner needs to transfer ownership before leaving. A removed member needs a fresh invitation to rejoin.

## Share a team project

Open **Settings → Cloud → Teams**, choose the team, then open **Projects → Manage members** beside a project. Search for a member and select them to change their access. A team member sees only projects shared with them. If an owner removes their own grant, they can still manage grants and can explicitly grant their access again.

Revoking project access stops new keys and access renewals. The previously issued access lasts until its expiry. Remaining devices fetch fresh keys before resuming sync with a new lease. Everyone keeps material previously downloaded. Device management, command access and personal sessions stay with their signed-in user.

Leaving a team or removing a member revokes that person's grants for every team project and keeps the projects available to the other members.

## Transfer team ownership

The owner can select an active member under **Team members** in Cloud settings and offer them ownership. Roles stay the same until that person accepts. The owner can cancel the offer and the recipient can decline it. One offer can be pending at a time.

After acceptance, the former owner becomes a member. Both people keep the project grants they already had. The new owner can change the team's grants and membership. The former owner can choose **Leave team**. Leaving ends their remaining grants under the same revocation rules as other team members.

*Updated at: 2026-12-07*
