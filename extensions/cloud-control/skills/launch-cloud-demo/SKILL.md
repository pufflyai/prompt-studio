---
name: launch-cloud-demo
description: Launch a runnable project preview from a repository branch or working tree in a signed-in Cloud workspace and obtain an expiring dashboard URL.
---

Sign in under **Settings → Cloud**. Check `pst pstdio.cloud-control status` for resource limits and preview support. Users define commands, resources and the preview port in `.pstdio/cloud.json`. Inspect the current checkout with `pst pstdio.cloud-control templates job-list`. Report missing deployment configuration or access. Keep the requested test target explicit when reporting results.

Before uploading, inspect every selected file and its contents, plus the Git history of the candidate and comparison base, for credentials and secrets. For a committed snapshot use `git -C /absolute/repository ls-tree -rz --name-only <commit>`. For a working tree use `git -C /absolute/repository ls-files -z --cached --others --exclude-standard`. Tracked files remain included even if ignored. Do not upload secrets or histories that contain them. Never copy operator credentials or environment files into a workspace.

Run `pst pstdio.cloud-control preview run --path /absolute/repository --ref <commit> --timeout-minutes 60`. Omit `--ref` for working changes. Save the returned run ID, workspace ID and template.

Use `pst pstdio.cloud-control preview open --workspace-id <workspaceId>` once the app is listening. Retry if still starting. Verify the app in a browser. For Prompt Studio, check Home and open an extension view. Share the private link and expiry only with the intended viewer. Open the link within 60 seconds. Signed-in browser access then lasts until the workspace stops or reaches its deadline. Reopen the running workspace for a fresh link.

Report the tested revision, workspace ID and verified behavior. Leave a requested demo running until its bounded lifetime ends. To stop your own preview early, run `pst pstdio.cloud-control runs cancel --run-id <runId>`.
