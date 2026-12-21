# Protect your projects during the SQLite pilot

The released app still uses PGlite. You can keep using your existing projects.
There is no manual upgrade step for an existing home. Turning on the SQLite
pilot will refuse to open a PGlite home. Keep the two installations separate.

## Before you try the pilot

1. Finish any active work and [stop the runtime](0005-troubleshooting.md#stop-or-restart-the-runtime).
2. Keep a private backup of your complete Prompt Studio home. The default
   location is `~/.pstdio`. If you set `PSTDIO_HOME`, use that directory
   instead. Also back up linked project folders and any storage you placed
   outside the home.
3. Use a new, empty home, matching pilot extensions and disposable projects.
   Leave the database, storage and account paths inside that new home.
   Avoid connecting a test copy to a shared project. Switching a project on
   the relay affects other devices.

To return to the released app after testing a fresh home, close the pilot,
unset `PSTDIO_EXPERIMENTAL_SQLITE` and select your original home. Changes in
the test home stay there.

## If an upgrade was interrupted

Only a test build with a separate conversion step can start a switch.
Keep the entire home together. Do not remove lock files, rename databases
or copy individual files between devices.

- **Before the switch was committed**, the PGlite database remains in its
  original location. If the pilot refuses that home, close it and use the
  previous build with the pilot flag unset.
- **After the switch was committed**, reopen the same home with the same
  SQLite pilot build and settings. It checks the files and resumes the move.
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

Check your project list, recent edits, attachments and extension settings.
Confirm that other devices have received shared changes before retiring any
copies. A database backup alone cannot restore file contents. Keep the
storage directory, project record files and their document directories together.

The backup under `backups/sqlite-upgrade-<time>/` contains the original
database and a `README.md` with restore instructions. Restoring it takes
you back to the time of conversion. It cannot undo a shared project's relay
switch. You may need to sign in again.

**Leave the upgrade notice in place if you might need help recovering newer
edits.** For up to 30 days, Prompt Studio keeps a local record of edits in
`upgrade/since-upgrade.jsonl`. Reading the notice keeps the log. Dismissing
it deletes the log. The log can help with manual recovery of project edits.
It cannot replay new sessions or notifications. Keep it private along with
your backup. Both may contain sensitive project content.

*Updated at: 2026-12-21*
