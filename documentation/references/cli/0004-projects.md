# Projects

A project is a folder that Prompt Studio opens with its own tools, settings, data, and workspaces. These commands create, list, inspect, and remove projects.

```sh
pst projects create [name] [--path <folder>]
pst projects list [--cloud]
pst projects view [--project-id <project-id>]
pst projects delete <project-id>
pst projects delete-local <project-id> [--discard-unsynced]   # unreleased
pst projects download <project-id>                             # unreleased
pst projects delete-cloud <project-id> --confirm               # unreleased
pst projects deletion-status <project-id>                     # unreleased
pst projects environment          # from the release after 0.43.x
pst projects bind <project-id> --environment <environment-id> --name <name> --path <folder>   # from the release after 0.43.x
pst projects recovery-points <project-id>   # on main
pst projects restore <project-id> --hours <1|12|24> --captured-at <time> [--extension-id <extension-id>]   # on main
pst projects returned-changes <project-id> [apply|discard|dismiss]   # unreleased
pst projects folder sources <project-id>   # unreleased
pst projects folder status <project-id>    # unreleased
pst projects folder capture <project-id>   # unreleased
pst projects folder download <project-id> --device <device-id> --source <source-id> [--no-wait]   # unreleased
pst projects folder restore <project-id> --device <device-id> --source <source-id> --path <new-folder> [--no-wait]   # unreleased
pst projects folder cancel <project-id>    # unreleased
```

`create` uses the current directory and its folder name unless you pass `--path` or a name. Git is optional. Numeric and Unicode folder names work. Choosing the same folder again, including through a symlink, opens its existing project. Choosing a child folder creates a separate project, even inside a Git repository.

```sh
pst projects create --path ./notes
pst projects create "My tools" --path ./tools
```

The runtime writes `.pstdio/config.json` in the folder, sets up the default extensions, and creates the default workspace. Sessions in that workspace share the folder. You can rename the project in its settings.

Commands find the project from the nearest `.pstdio/config.json` in the current folder or a parent folder. They do not move up to a containing Git root. The project's default workspace decides where its files are, even when an old config file exists elsewhere. A folder with this file is a linked project. Commands that act on a project, such as `pst extensions add` and `pst workspaces`, need one.

`delete` removes the project from Prompt Studio. The folder and its contents stay on disk. Resources that a workspace provider created follow that provider's deletion rules. Projects created locally with no Cloud enrollment can be deleted while offline or signed out. An existing project with unverified membership may require a Cloud connection. For a syncing project, use Make local first to stop account-wide sync, then delete the copy on this device.

Use `list --cloud` to see this device's project presence and outstanding deletion receipts as JSON. A Cloud only entry takes an explicit `download` to restore. Catalog and status commands only read existing state.

`delete-local` removes this device's downloaded data and keeps the project available from Cloud. The source folder and other devices' copies stay in place. If uploads are pending or the device cannot verify completion, including when offline, pass `--discard-unsynced` to accept possible loss. The host rechecks before removal. Repeat the command to finish interrupted cleanup.

`download` requires a connection to Cloud and prints whether the download is in progress or ready. The host prepares the project folder after the copy becomes ready.

`delete-cloud --confirm` retires the Cloud project permanently. Downloaded copies remain available as local projects, including edits made offline. `projects local` (Make local) stops sync and keeps the shared identity available for a later merge. The deletion command prints the affected scope to stderr and an operation receipt to stdout. A receipt in state `deleting` or `needs-attention` represents unfinished cleanup. If the start reply is lost, run `deletion-status` when connected. Repeating confirmed deletion resumes the operation with the same ID. The Cloud catalog can show cached receipts offline.

Run `pst projects <command> --help` for current options.

`environment` and `bind` are on `main` and ship in the release after 0.43.x. The 0.43.x CLI does not have them.

`environment` prints this runtime's stable environment ID as JSON. `bind` associates a known workbench (project) ID with an existing folder in that environment. Pass the ID returned by `environment` to select the target explicitly. The command preserves existing bindings and prints the resulting local workspace as JSON. It does not grant cloud access or start synchronization. Existing local projects stay independent.

`recovery-points` and `restore` are on `main` and first ship in 0.46.0. `recovery-points` prints this device's recovery points for a cloud project as JSON, with each point's period, capture time and restorable extensions. `restore` writes the difference to one of those points as a normal edit, so it syncs to your other devices. Pass the exact `capturedAt` from the list. See [Restore project data](../../guides/concepts/0006-restore-project-data.md).

`returned-changes` is unreleased. Without an action it lists the changes this device made while signed out of a cloud project's account, and this device's changes that Cloud replaced because another device changed them first. A large return after signing out waits on this device: `apply` uploads it, keeping fields other devices changed meanwhile, and `discard` drops it and shows Cloud's copy. `dismiss` clears the replaced list. See [ADR 0139](../../adrs/0139-devices-that-return-never-override-in-sync-devices.md).

`projects folder` is unreleased and works on macOS and Linux. It recovers a cloud project's folder from a copy that one of your devices captured, without a Git host or the source device online. Each device whose folder has a root `.pstignore` captures it under that file and uploads an encrypted copy; a folder without one is not copied. Your other devices download every completed copy automatically.

- `sources` prints the copies as JSON: device, source, original folder, capture times, included files and bytes, the applied `.pstignore`, Git state, and whether every byte is already on this device (`available`).
- `restore` creates the new folder. The path must not exist, not even as an empty folder, and its parent must exist. The copy is downloaded first if needed, written into a hidden sibling staging folder, verified and then moved into place with a rename that refuses an existing folder. If something creates the folder meanwhile, the restore fails and that folder stays unchanged. The restored folder becomes the project's folder through the normal attach flow, unless the project already has a folder on this device. A relative `--path` is resolved from your current folder. Restored hooks, scripts and automations are not run, and the folder's own extensions stay disabled until you enable them. Working Git administration that lived outside the source folder is rebuilt under `.pstdio/recovery/`, which Git ignores. Git links to administration that was not restored are left out, so the restored folder never changes another repository on this computer. Restored files keep permission bits only. A restored folder that became the project's folder is captured at once and uploaded as this device's own copy when it has a root `.pstignore` (copies taken before PS-1130 may restore without one and are then not copied again); the source device's copy stays listed and restorable.
- `download` and `restore` wait and print progress to stderr, then print the same JSON as `status` and the project's sync status. A failed or cancelled operation exits with status 1 and prints its error code and message. Ctrl-C cancels it and removes only its staging folder. Pass `--no-wait` to return immediately.
- `capture` captures this device's folder now. `cancel` stops a running download or restore.

The device must have connected to Cloud once since Prompt Studio started, so it can unlock its private copies.


Cloud JSON listing retains `account` and `membershipKnown`. When `membershipKnown` is false, `presence: "unknown"` on a locally listed copy means its Cloud membership has not been established. Projects recorded as local on this device still show `presence: "local"`. When membership is unknown, empty Cloud and deletion arrays are incomplete. Use `list --team <team-account-id>` to verify a team project’s presence. `delete-cloud --confirm` requires a signed-in catalog account and pins the deletion to it.

## Team projects

Use the same Google sign-in on each device. Create a team with `pst teams create "Studio Team"` and find its stable account ID with `pst teams list`. Cloud sync needs early access for that team.

```sh
pst projects create "Studio Notes" --path /path/to/new-folder --team <team-account-id>
pst projects list --team <team-account-id>
```

The team owns a newly created project. Opening an existing personal project folder keeps its account. Your other signed-in devices can discover the team project using the same account ID.

Pass `--team <team-account-id>` for team-scoped `delete-local` and `delete-cloud` confirmation lookups.

## Team invitations

For a desktop invitation without email, use `pst teams invite-code <team-account-id>`. Share the returned code privately; it is displayed once, expires after 24 hours and admits one signed-in person. Use `pst teams invite-codes <team-account-id>` to list IDs and expiry without retrieving secrets. Cancel one with the existing `pst teams cancel-invitation <team-account-id> <invitation-id>` command.

Pass a code on standard input to `pst teams inspect-invite-code`, check the named team and current identity, then pass it to `pst teams join-code` to accept. Do not put codes in command arguments or shell history. A code is transferable: anyone holding it may accept while signed in. Joining never grants project access. Removing a member invalidates all outstanding desktop codes; issue fresh codes for deliberate re-admission.

Recipient-bound invitations remain available:

Use `pst teams members <team-account-id>` for the roster. For a Google recipient, run `pst teams invite <team-account-id> <verified-email>`. For a Microsoft work account, run `pst teams invite-microsoft <team-account-id> <tenant-id> <object-id>` with the recipient’s Entra tenant and user object IDs. Share the returned link privately. Use `pst teams invitations <team-account-id>` to see outstanding invitations and `pst teams cancel-invitation <team-account-id> <invitation-id>` to cancel one.

Open the link in a browser or pass it on standard input to `pst teams inspect-invitation`. After checking the team and signed-in address, pass the link on standard input to `pst teams join` to accept. Avoid storing the link in shell history. Membership gives access to the roster and does not grant projects.

Use `pst teams remove-member <team-account-id> <user-id>` as the owner or `pst teams leave <team-account-id>` as a member. The sole owner must transfer ownership before leaving.

## Team project access

As the team owner, use `pst teams project-access <team-account-id>` to list the team projects you can manage and their granted user IDs. Use `pst teams members <team-account-id>` to obtain the stable user IDs.

Use `pst teams grant-project <team-account-id> <project-id> <user-id>` to grant read and write access for one project. Use `pst teams revoke-project <team-account-id> <project-id> <user-id>` to remove it. The personal account, other grants and downloaded copies stay available.

## Transfer team ownership

Use `pst teams members <team-account-id>` to get the stable recipient ID, then `pst teams offer-ownership <team-account-id> <user-id>`. The owner or recipient can get the offer ID with `pst teams ownership-offer <team-account-id>`.

Use `pst teams answer-ownership <team-account-id> <offer-id> accept` as the recipient, or substitute `decline`. The owner uses `cancel` to close the pending offer before starting another. After acceptance, the former owner can run `pst teams leave <team-account-id>`.

*Updated at: 2026-11-24*
