---
name: run-tests-remotely
description: "Run the repository's test suite in a signed-in Cloud workspace instead of this machine, and manage those environments. Use as the primary agent testing workflow, including focused checks, full suites and test:review, when remote testing is available."
metadata:
  version: 0.1.0
---

Sign in under **Settings → Cloud**. Check `pst pstdio.cloud-control status` for resource limits and preview support. Users define commands, resources and the preview port in `.pstdio/cloud.json`. Inspect the current checkout with `pst pstdio.cloud-control templates job-list`. Report missing deployment configuration or access. Keep the requested test target explicit when reporting results.

Before uploading, inspect every selected file and its contents, plus the Git history of the candidate and comparison base, for credentials and secrets. For a committed snapshot use `git -C /absolute/repository ls-tree -rz --name-only <commit>`. For a working tree use `git -C /absolute/repository ls-files -z --cached --others --exclude-standard`. Tracked files remain included even if ignored. Do not upload secrets or histories that contain them. Never copy operator credentials or environment files into a workspace.

Run `pst pstdio.cloud-control run --path /absolute/repository --ref <commit> --wait false`. Omit `--ref` for working changes. Pass `--base <ref>` to select the comparison base or `--command` to override the project test command. Check that the selected image has the tools required by the suite. A Bun-only run cannot qualify a Docker or browser suite.

Save the run and environment IDs. Collect the result with `pst pstdio.cloud-control runs show --run-id <runId>`. Reuse the same ID after interruptions. Inspect the saved log on failure. Report the revision, command, status, exit code and log path. Check the workspace ended in Cloud Control. Cancel only your own run with `pst pstdio.cloud-control runs cancel --run-id <runId>`.

Signed-in workspaces are disposable. Manual controller configuration and reusable environments are described in the Cloud Control remote testing guide.
