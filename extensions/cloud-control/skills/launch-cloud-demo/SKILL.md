---
name: launch-cloud-demo
description: Launch a runnable project preview from a repository branch or working tree in a signed-in Cloud workspace and verify the repository’s demo workflow.
---

Sign in under **Settings → Cloud**. Before launching or opening a preview, each person must run `pst pstdio.cloud-control status` in their own environment. Continue only if both `available` and `preview` are true and the manual **Preview URL helper** is unset. Otherwise, stop and report the limitation. Users define commands, resources and the preview port in `.pstdio/cloud.json`. Inspect the current checkout with `pst pstdio.cloud-control templates job-list`.

Check the target repository's preview guide before launching. In the Prompt Studio repository, follow `documentation/guides/development/0025-preview-tours.md`. Every review preview needs a tour written for that demo. Prepare the starting state, give each step one concise instruction tied to a real control, and launch from the repository root with `bun run demo --tour /tmp/tour.json --ref <commit> --timeout-minutes 60`. Click through the highlighted controls and verify **Dev tools → Restart tour** before handing it over.

For projects without their own launcher, run `pst pstdio.cloud-control preview run --path /absolute/repository --ref <commit> --timeout-minutes 60`. Omit `--ref` for working changes. Save the returned run ID, workspace ID and template.

Use `pst pstdio.cloud-control preview open --workspace-id <workspaceId>` once the app is listening. Retry if still starting. Verify the app in a browser. For Prompt Studio, check Home and open an extension view.

Give authorized reviewers the workspace ID. While the workspace is running, its owner can reopen the preview through **Open app preview** in Cloud Control or `pst pstdio.cloud-control preview open --workspace-id <workspaceId>`. Keep preview URLs out of tickets, Activity, PRs and chats. If the reviewer lacks access, report the limitation.

Keep previews in Prompt Studio Cloud. Never expose the local machine to reviewers, open a public tunnel, or run a service that issues invitations on someone else's behalf. Share screenshots only through an access-controlled channel approved by the user.

Report the tested revision, workspace ID and verified behavior. Leave a requested demo running until its bounded lifetime ends. To stop your own preview early, run `pst pstdio.cloud-control runs cancel --run-id <runId>`.
