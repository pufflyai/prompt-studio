---
name: launch-cloud-demo
description: Launch a runnable project preview from a repository branch or working tree in a signed-in Cloud workspace and open it with single-use invitation URLs.
---

Sign in under **Settings → Cloud**. Check `pst pstdio.cloud-control status` for resource limits and preview support. Users define commands, resources and the preview port in `.pstdio/cloud.json`. Inspect the current checkout with `pst pstdio.cloud-control templates job-list`. Report missing deployment configuration or access.

Check the target repository's preview guide before launching. In the Prompt Studio repository, follow `documentation/guides/development/0025-preview-tours.md`. Every review preview needs a tour written for that demo. Prepare the starting state, give each step one concise instruction tied to a real control, and launch from the repository root with `bun run demo --tour /tmp/tour.json --ref <commit> --timeout-minutes 60`. Click through the highlighted controls and verify **Dev tools → Restart tour** before handing it over.

For projects without their own launcher, run `pst pstdio.cloud-control preview run --path /absolute/repository --ref <commit> --timeout-minutes 60`. Omit `--ref` for working changes. Save the returned run ID, workspace ID and template.

Use `pst pstdio.cloud-control preview open --workspace-id <workspaceId>` once the app is listening. Retry if still starting. Verify the app in a browser. For Prompt Studio, check Home and open an extension view.

The returned URL is a one-time invitation. Its first request exchanges the token for a cookie in that browser; every later request, from a second click, another browser or device, or a chat or ticket link preview, fails with `Invalid preview token`. `expiresAt` is when the browser session it starts ends, not a reuse window. Open the URL yourself right away. Never post it in tickets, Activity, PRs, Slack or other chats. For another browser or viewer, run `preview open` again.

To give reviewers a link they can open repeatedly, serve a private launcher that runs `preview open` on each click and redirects to the fresh URL. Mint only on an explicit action, such as a button that submits a POST, never on GET, so link previews don't spend invitations. Anyone with the launcher link can open the preview until the workspace ends, so share it only with the intended viewers.

Report the tested revision, workspace ID and verified behavior. Leave a requested demo running until its bounded lifetime ends. To stop your own preview early, run `pst pstdio.cloud-control runs cancel --run-id <runId>`.
