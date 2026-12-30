# Cloud sync

Keep project data in sync between your computers. Cloud access is available to accounts with early access.

## Sign in

Open **Settings → Cloud → Cloud settings** and sign in in your browser. You can open Settings from the project picker even if you have no local projects. The project picker lists the Cloud projects available to that account. Select the existing project and choose its folder or let Prompt Studio manage one. A project marked **Cloud only** has no downloaded copy on this device. Choose **Download** on that entry.

To stop syncing on this device, choose **Sign out** in **Settings → Cloud → Cloud settings**. For a self-hosted deployment, set **Deployment URL** in **Settings → Cloud → Cloud settings → Advanced** before signing in.

Cloud sign-in and project sync are built in. The **Prompt Studio Cloud** extension provides team administration and managed-extension settings. An account without early access cannot download or publish Cloud projects.

## Sync a project

To publish a local project, open **Settings → Cloud → Cloud settings** and choose **Sync with Cloud**. The project keeps its local ID when it joins your account. Wait for **Synced** before relying on another computer's copy.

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

Open **Cloud sync** in the status bar and expand **Sync activity** to see project data sources
and recent file transfers. Active transfers show progress when the file size is known.
If a source stalls and offers **Retry**, retry it from this list. Other sources keep working.

Downloads with no progress for 30 seconds cancel and retry automatically. Receiving bytes
resets the timer. Upload progress advances when Cloud acknowledges each part. If an upload
stalls while waiting for a response, retry its source from **Sync activity**.

## Manage devices

Open **Settings → Cloud → Cloud settings → Your devices**. Choose **Rename**, enter a name and choose **Save**. Choose **Remove** to remove a device from the account. The current computer is marked **This device**.

## Make a project local

In **Settings → Cloud → Cloud settings**, choose **Make local** and confirm. Syncing stops on this device immediately. Other devices discover the change when they refresh account membership; an idle device may take up to a minute. Each device keeps its copy. With the Teams flag on, you can choose **Only this device** in [the status bar](#share-a-project-from-the-status-bar) instead. For a team project, only the owner of the team can do that.

Choose **Sync with Cloud** to enable syncing again. The copies merge. Where both copies changed the same thing, one change is kept.

## Remove a device copy or delete a Cloud project

In a Cloud project's Danger zone, **Delete local version** removes this device's downloaded Prompt Studio data. Other devices keep their copies, and your selected source folder remains on disk. Prompt Studio asks for explicit acknowledgement if uploads are pending or their completion is unknown. The project stays in the picker as **Cloud only**. Open that entry and use **Download** when you want a copy on this device again.

**Delete cloud project** permanently removes the stored Cloud data, files, history, recovery data, and project encryption keys. Downloaded copies become local projects, including work done offline. A device that is offline makes that transition when it reconnects. You can follow cleanup from the picker and retry if it needs attention. A Cloud only entry disappears when cleanup finishes.

**Make local** stops syncing and preserves the option to merge with Cloud later. A permanently retired project identity cannot reconnect to Cloud.

## Share a project from the status bar

The [Teams flag](../features/0017-settings.md#feature-flags) adds these controls. It starts off.

Open **Prompt Studio Cloud** in the status bar. After you sign in, choose where the open project syncs:

| Place | Who has the project |
| --- | --- |
| Only this device | Nobody else. The project does not sync. |
| All your devices | You, on every computer where you sign in. |
| A team you own | Every member of the team who can open it. |

Choose **New team…** to create a team and share the project with it in one step. If the project is already in a team, Prompt Studio asks before it moves. Members of a team created here can open all its projects. The project keeps its history, files and sessions when it changes place, and your other devices follow. Your own sessions stay private to you.

If you take a project out of a team, its members stop getting changes. Everyone keeps the copy they have. Before a project leaves a team or stops syncing on all your devices, Prompt Studio asks you to confirm. The status bar item offers this only to the team owner. Members find **Make local** in **Settings → Cloud → Cloud settings**.

Choose **Invite** below the team's members to create a link for up to 10 people. It works for seven days and is shown once. After joining in the browser, a person opens the project in Prompt Studio and downloads it. If they open the app with another account, it asks them to sign in with the one that joined. Each new link leaves earlier ones working. Choose **Reset link** to stop them all.

A team created in **Settings → Cloud → Teams** shares each project separately. Give a new member access there before they open the link's project.

### Pay for Cloud

Some Cloud services sell Cloud per person. Self-hosted services have no payments. If your account has no Cloud access yet, the item offers **Sync on all your devices** and **Share with a team**. Choose one, choose the number of seats, check the price and pay in the browser. Prompt Studio then finishes what you chose.

One subscription covers you, every team you own and everyone in those teams. You use one seat, and so does each other person. A person who is in more than one of your teams still needs only one seat. The people you invite pay nothing. To invite people, you need a free seat. If every seat is used, choose **Add seats** in the invite step. A person who leaves your teams frees their seat, and you keep paying for it until you lower the number.

To change the number of seats, the payment method or cancel, open **Settings → Cloud → Cloud settings**. Prompt Studio shows what more seats cost today, for the days until your next payment, before you pay. Fewer seats lower your next payment, and the current month is not refunded.

If a payment fails, syncing goes on until the date that Prompt Studio shows. If the subscription ends, syncing pauses and every device keeps its projects. Subscribe again to continue.

The project picker groups projects by place. **Create project** asks where the new project belongs, then for its folder.

## Create a team project

The Teams flag also controls the Cloud extension’s Teams panel. CLI commands and existing team projects remain available without the flag.

After signing in, open **Settings → Cloud → Teams** and choose **… → Create team…**, or use `pst teams create "Studio Team"`. When Cloud early access is enabled for the team, choose it under **Create project** in the project picker and select a folder. If the folder already holds a project of yours, that project joins the team. A folder whose project belongs to another team is refused. Your other signed-in devices list the same project under the team.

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

*Updated at: 2026-12-27*
