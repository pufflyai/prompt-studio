---
name: run-tests-remotely
description: "Run the repository's test suite on an approved Cloud runner instead of this machine, and manage those environments. Use as the primary agent testing workflow, including focused checks, full suites and test:review, when remote testing is available."
metadata:
  version: 0.1.0
---

Sign in under **Settings → Cloud** and check `pst pstdio.cloud-control status`. With default runner settings, Cloud Control uses the approved runner on that deployment. A working workspace list does not guarantee runner access. Report a missing runner or an account denial to the operator. Explicit operator configurations keep their own connection.

Use cloud workspaces as the primary place to run agent tests, including focused red/green checks and `test:review`. Remote testing runs a test command on a cloud machine. It uploads your working tree as Git sees it: committed files, your uncommitted edits and new files that are not ignored. It omits ignored untracked files such as `node_modules` and build output; tracked files and candidate and comparison-base Git history are included. Inspect the selected files and history for secrets before uploading. An ancestor commit in the uploaded candidate or comparison history can still contain a credential; if inspection finds one, do not upload that history. Rotate the credential and choose a history without it. Your machine stays free while the tests run.

## Check that it is available

```sh
pst pstdio.cloud-control status
```

`available: true` means you can use it. If it says `available: false`, run the tests locally as usual and mention the listed problems to the user. Keep required hosted verification pending until the runner is available.

## Run the test suite

From the repository root:

```sh
pst pstdio.cloud-control run --path "$(git rev-parse --show-toplevel)"
```

This waits until the run ends and prints JSON:

- `status`: `passed`, `failed`, `timed_out`, `canceled` or `error`
- `exitCode`: the test command's exit code
- `tail`: the last 60 lines of output
- `logPath`: the full log on this machine. Search it with `rg` or read the relevant parts. Do not print the whole file.
- `runId` and `environmentId`

Without `--command`, the run uses the project's configured test command (`testCommand` in `status`). To run part of the suite, pass a shell command that runs in the repository root, for example:

```sh
pst pstdio.cloud-control run --path "$(git rev-parse --show-toplevel)" --command "bun install --frozen-lockfile && bun run test:unit"
```

The run is linked to your session automatically. List runs with `pst pstdio.cloud-control runs list` and read one with `runs show`.

A run starts an isolated environment unless you select one with `--environment <id>`. It stops the environment after the result is finalized, including when the suite fails. Pass `--keep-environment true` to keep it warm, then select its ID explicitly for another run.

If the remote result disagrees with what you expect, look for the cause in the log first. The remote machine is Linux amd64, not this machine's platform.

The equipped test runtime supplies Docker and Compose through a daemon dedicated to each workspace. Uploads include a self-contained Git repository, comparison refs and history without host Git configuration, hooks or credentials. Check `docker info`, `docker compose version` and `git merge-base origin/main HEAD` before review on an older deployment; ask the operator to upgrade it if prerequisites are missing. For review, commit the candidate, fetch the intended base on the host, then run `--ref <commit>` with `--command "bun install --frozen-lockfile && bun run test:review --base origin/main --desktop-in-ci"`. The flag leaves native desktop checks to GitHub Actions; require passing evidence for that exact candidate. Install the repository-pinned Playwright browser when selected suites need it. Focused checks do not replace the review gate.

## Long runs

Add `--wait false` to start a run and get its `runId` immediately. Then wait for it later:

```sh
pst pstdio.cloud-control runs show --run-id <runId>
```

`runs show` also picks up a run whose `run` command was interrupted. `runs list` shows recent runs. `runs cancel --run-id <runId>` stops a run.

## Manage environments

```sh
pst pstdio.cloud-control environments list                 # id, state, busy
pst pstdio.cloud-control environments create               # start one ahead of time
pst pstdio.cloud-control environments stop --environment <id>
pst pstdio.cloud-control environments stop --all
```

Environments expire at the approved template's deadline. Stop the ones you started when your task is done and you do not expect more runs soon. During concurrent work, stop only your own environment IDs.

## Agent branch workspaces

Pass `--path` for the target worktree. Use `--ref <branch-or-commit>` to test an exact commit, or `--branch-template true` to publish a version for the current worktree including uncommitted edits. For a Prompt Studio instance, use `pst pstdio.cloud-control preview run --path <worktree> [--ref <branch-or-commit>]`. When it returns a workspace ID, run `pst pstdio.cloud-control preview open --workspace-id <id>` to obtain a browser link on the configured operator device. Share the expiring link only with the intended viewer.

Each Kito preview receives an independent HTTPS origin, invitation, browser session and app state. Multiple previews can stay open together within actual cloud capacity; never stop another session's preview to open yours. New certificates may take several minutes to become ready. Save `workspaceId`, `url` and `expiresAt` separately for each preview; keep the invitation URLs private. Reopening does not extend the preview lifetime.

Source history covers the selected candidate and comparison base, with refs pointing into those histories. The default base is `origin/main` (then local `main` or `master` when available). Choose a named branch, tag, custom ref or commit SHA; resolve HEAD-relative expressions to a SHA on the host. Pass `--base <ref>` to the remote command for another comparison base, and use the same base in `test:review`. Fetch it on the host before upload. Unrelated workspace branch histories stay on the host.
