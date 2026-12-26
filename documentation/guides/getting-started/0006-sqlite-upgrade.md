# Protect your projects during the SQLite upgrade

This build always uses SQLite. It opens a fresh home or a verified SQLite
home. It stops if it finds an existing PGlite database. Changing
`PSTDIO_EXPERIMENTAL_SQLITE` no longer switches engines.

## Before opening this build

1. Close Prompt Studio on the device. Back up your entire home directory
   and project folders. The default home is `~/.pstdio`. If you set
   `PSTDIO_HOME`, back up that directory.
2. Keep the previous application and home together until an offline
   upgrade has verified the copy. This build cannot start a conversion.
3. For a fresh installation, point `PSTDIO_HOME` at a separate empty
   directory. Use extensions compatible with the Records API (0.7.0).
   Leave database, storage and account paths at their defaults.

To return to an earlier installation, close this build and open the
previous application with its original home. Changes in a separate
SQLite home stay there.

## If an upgrade was interrupted

An offline conversion must verify the staged files before starting a switch.
Keep the entire home together. Do not remove lock files, rename databases
or copy individual files between devices.

- **Before the switch was committed**, the PGlite database remains in its
  original location. If this build refuses that home, close it and use the
  previous build.
- **After the switch was committed**, reopen the same home with the same
  SQLite build and settings. It checks the files and resumes the move.
  If it reports missing or changed data, stop and keep both the working
  directory and backup. Save the error from [the runtime log](0005-troubleshooting.md#read-the-log)
  before requesting help.

## When another device upgrades a shared project

The first verified copy can start syncing automatically. An older client
that shows an upgrade notice keeps your local edits. Update that device
before expecting its changes to appear elsewhere.

If you see **Waiting for a device that has all of this project’s changes**,
open the most recently synced device with the upgraded build. Leave it
connected until sync finishes. The project and your private history can
finish at different times.

If no complete device is available, **Continue from this device** starts
the named part of the project from this copy. Other devices send their
remaining edits when they reconnect. Keep those copies until you have
checked for conflicting changes.

## After a conversion

Check queued and delayed automation before quitting. The SQLite runtime keeps runs in memory. After a restart, verify any external effects before resubmitting unfinished work.

Check your project list, recent edits, attachments and extension settings.
Confirm that other devices have received shared changes before retiring any
copies. A database backup alone cannot restore file contents. Keep the
storage directory, project record files and their document directories together.

The backup under `backups/sqlite-upgrade-<time>/` contains the original
database and a `README.md` with restore instructions. Restoring it takes
you back to the time of conversion. It cannot undo a shared project's relay
switch. You may need to sign in again.

For up to 30 days, Prompt Studio keeps a local record of edits in
`upgrade/since-upgrade.jsonl`. This log can help you recover project edits
manually. It cannot replay new sessions. Keep the log and your backup
private because both may contain sensitive project content.

If you used the old inbox, look for exported history under
`pstdio.db-migration-exports/` in your Prompt Studio home.

*Updated at: 2026-12-21*
