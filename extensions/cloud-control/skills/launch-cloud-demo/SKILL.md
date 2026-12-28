---
name: launch-cloud-demo
description: Run and verify a project's reusable signed-in Prompt Studio Cloud preview from a Git revision or workspace, then stop or hand off the bounded run.
---

Sign in under **Settings → Cloud**. Before launching or opening a preview, check `pst pstdio.cloud-control status` in your environment. Continue only if both `available` and `preview` are true and the manual **Preview URL helper** is unset. Otherwise, stop and report the limitation.

Check that the selected code is trusted and the uploaded source and Git history contain no secrets. Review the template for the source you plan to run.

- For working changes, inspect the selected workspace's `.pstdio/cloud.json` with `pst pstdio.cloud-control templates job-list`. Use `create-cloud-preview-template` if it lacks a runnable preview.
- For a revision, resolve the commit in the target repository and inspect `git show <commit>:.pstdio/cloud.json` and the scripts it runs. Pass that same SHA to the launch command. If the template needs changes, test the working copy or commit the changes and select the new SHA.

Follow the target repository's preview guide. For every Prompt Studio review preview, prepare a demo-specific tour as described in `documentation/guides/development/0025-preview-tours.md`. Set up the starting state and write one short instruction per highlighted control. Launch from the repository root with `bun run demo --tour /tmp/tour.json --ref <commit> --timeout-minutes 60`. Omit `--ref` for working changes. Save the run ID and workspace ID. Choose **Open app preview** in Cloud Control when the app is listening. Click through each step and verify **Dev tools → Restart tour** before sharing.

For projects without a custom launcher, choose one of these paths.

At the top of the workspace view, **Run preview** uses the selected working tree, including uncommitted changes and non-ignored new files. It opens the Cloud machine. Choose **Open app preview** at the top of the machine's **Test output**, **Workspace logs** or **Monitoring** view when the app is listening.

For an exact revision, run `pst pstdio.cloud-control preview run --path /absolute/repository --ref <commit> --timeout-minutes 60`. Omit `--ref` for working changes. Save the returned run ID, workspace ID and template. Use `pst pstdio.cloud-control preview open --workspace-id <workspaceId>` once the app is listening. Retry opening the same machine if still starting.

Verify the app in a browser and reopen the same stable Cloud URL. Check a representative user flow. For Prompt Studio, check Home and open an extension view. Each browser signs in independently and must have access. Sign-in should return to the requested app. A link preview or prefetch cannot grant or consume access.

Link the preview to the ticket it demonstrates:

```sh
pst pstdio.cloud-control preview link --run-id <runId> --from '{"extensionId":"pstdio.planner","type":"ticket","id":"<ticket id>","projectId":"<project id>"}'
```

`preview run` already links the preview to the calling session. Pass `--name` there to choose the name shown on links. A link stores the run ID, never the URL, and opens the Cloud workspace only while the preview runs.

Share only the credential-free Cloud URL and deadline with intended authorized viewers through an approved private channel. Keep links out of logs, tickets, Activity, PRs and public chat. Never publish invitation tokens, cookies or credentials. If a legacy deployment returns an invitation or lacks stable links, stop and report the limitation.

Keep previews in Prompt Studio Cloud. Never expose the local machine to reviewers, open a public tunnel, or run a service that issues invitations on someone else's behalf. Share screenshots only through an access-controlled channel approved by the user.

Report the tested revision, workspace ID and verified behavior. Leave a requested demo running until its bounded lifetime ends. To stop your own preview early, run `pst pstdio.cloud-control runs cancel --run-id <runId>`.
