---
name: create-cloud-preview-template
description: Set up or repair a project's Run preview action in Prompt Studio Cloud. Use when a Git project needs a runnable web preview template in .pstdio/cloud.json.
---

## Inspect the selected workspace

Work at the selected Git root. Confirm it with `git rev-parse --show-toplevel` and check `git status --short`. Inspect the README, lockfiles, scripts, existing Cloud configuration and any demo seed data. Identify the web app, its supported installation and build steps, a foreground server command and one meaningful browser check. For a monorepo, choose the requested app and run from the repository root. Ask which app to use if ambiguous.

Sign in under **Settings → Cloud** and run `pst pstdio.cloud-control status`. Check that `available` and `preview` are true and the manual **Preview URL helper** is unset. Check CPU, memory, disk and available runtime tools. Report missing access or runtime requirements. Keep the preview in Prompt Studio Cloud.

## Create the project template

Inspect `pst pstdio.cloud-control templates job-list`. Preserve the tests entry and unrelated settings. Save the preview entry from the target workspace or edit its `.pstdio/cloud.json` directly. For example, for a Bun project with a Vite build and a preview script that accepts Vite flags, adapt this command to the project's actual scripts and limits.

```sh
pst pstdio.cloud-control templates job-save --kind preview --name docs-preview \
  --cpu 1 --memory 1Gi --disk 4 --port 4173 \
  --command 'bun install --frozen-lockfile && bun run build && bun run preview --host 127.0.0.1 --port "$PORT" --strictPort'
```

- Use a lowercase name with digits and internal hyphens, memory in Mi or Gi and disk in whole GiB. Choose port 1024–65535 excluding 3284, 5900, 5901, 6080, 9222 and 9229.
- Keep `$PORT` literal until Cloud starts the command. Listen on `127.0.0.1` inside the Cloud workspace. Serve the built assets and API through that port. Use `WORKSPACE_PREVIEW_ORIGIN` for origin checks when needed. Keep host checks enabled.
- Prefer the project's existing commands. For complex startup, add a small tracked project script. Use disposable fixtures, avoid production services and never embed credentials. Do not start a local reviewer server, tunnel or external host.

## Verify and hand off

Check the diff and list the templates again. Only launch trusted code. Review what will upload, including Git history, tracked edits and non-ignored new files. Exclude secrets and private data. Stop if the source cannot be uploaded safely.

Use the `launch-cloud-demo` skill without `--ref` to test the working copy. Verify the app's primary flow in a browser. Stop only your own test run unless a live demo was requested. Report the changed files, resource requirements, browser result and any limitations. Include the template and required scripts in the project change so teammates can use **Run preview** at the top of the workspace view.
