---
name: launch-cloud-demo
description: Launch a runnable project preview from a repository branch or working tree in a signed-in Cloud workspace and open it with single-use invitation URLs.
---

Sign in under **Settings → Cloud**. Before launching or opening a preview, each person must run `pst pstdio.cloud-control status` in their own environment. Continue only if both `available` and `preview` are true and the manual **Preview URL helper** is unset. Otherwise, stop and report the limitation. Users define commands, resources and the preview port in `.pstdio/cloud.json`. Inspect the current checkout with `pst pstdio.cloud-control templates job-list`.

Run `pst pstdio.cloud-control preview run --path /absolute/repository --ref <commit> --timeout-minutes 60`. Omit `--ref` for working changes. Save the returned run ID, workspace ID and template.

Use `pst pstdio.cloud-control preview open --workspace-id <workspaceId>` once the app is listening. Retry if still starting. Verify the app in a browser. For Prompt Studio, check Home and open an extension view.

The returned URL is a one-time invitation. The first request exchanges the token for a browser cookie. A link preview can consume it before the reviewer opens it. Keep invitation URLs out of tickets, Activity, PRs, Slack and other chats. Use a separate invitation for your browser checks.

For repeat access, give the authorized reviewer the workspace ID. While the workspace is running, they can choose **Open app preview** in Cloud Control or run `pst pstdio.cloud-control preview open --workspace-id <workspaceId>` in their signed-in environment each time. If they lack access or need a reusable URL, report the limitation.

Keep previews in Prompt Studio Cloud. Never expose the local machine to reviewers, open a public tunnel, or run a service that issues invitations on someone else's behalf. Share screenshots only through an access-controlled channel approved by the user.

Report the tested revision, workspace ID and verified behavior. Leave a requested demo running until its bounded lifetime ends. To stop your own preview early, run `pst pstdio.cloud-control runs cancel --run-id <runId>`.
