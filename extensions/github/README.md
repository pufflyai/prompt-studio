# GitHub

Link pull requests and GitHub Actions runs to tickets, sessions, or other project resources. Selecting a PR or run opens GitHub in your browser. The extension adds no sidebar item or detail page. It reads GitHub and saves relationships in Prompt Studio.

## Link from a ticket or session

1. Open **Related resources** on the source resource. Choose **Link resource** in the actions menu.
2. Paste a PR, Actions run, or job URL. You can also search imported resources by repository or number.
3. Choose the matching resource and select **Link**. Use **Context** for reference or **Result** for implementation evidence.

The label includes the repository and number, plus the host for GitHub Enterprise. Job and attempt URLs point to the parent run. Removing a relationship leaves the GitHub item intact. Searching or opening a URL alone creates no relationships.

## Read status at a glance

Tickets and sessions group links by resource type. Select a heading to collapse or expand that group. A status refresh preserves your choice.

An amber timer means a PR is in GitHub’s merge queue or a CI run is waiting to start. A green check means a run succeeded and a red cross means it failed. PR labels show Draft, Open, Review required, Changes requested, Approved, Queued, Merged or Closed. Changes requested is a review decision. Closed means the PR was closed without merging.

An up-right arrow marks a link that opens in your browser. Open resource views, the command palette and the link picker refresh statuses every 30 seconds while visible. Search fetches status for the matching results, including on first use. Lookups share recent display data for up to 20 seconds. If GitHub is unavailable, the ordinary PR or workflow icon still opens the link. Evidence reads always query GitHub directly.

## Link a PR and its checks

Replace the example ID with a resource ID from the current project. Run once per source. New links default to `context`. Rerunning the command keeps existing roles and metadata unless you explicitly change the primary link’s role.

```sh
pst pstdio.github link \
  --url https://github.com/acme/tools/pull/12 \
  --from '{"type":"ticket","id":"TICKET_ID","extensionId":"pstdio.planner"}' \
  --role result --include-runs

pst pstdio.github link \
  --url https://github.com/acme/tools/actions/runs/42 \
  --from '{"type":"session","id":"SESSION_ID","extensionId":"pstdio"}'
```

With `--include-runs`, the command reads the PR's current checks and links each distinct Actions run from the same repository to the source as context. Prompt Studio saves the PR and run links together. Rerun it to add new runs. Checks from other providers remain visible in the PR evidence. To link a run directly to a PR, use the PR as the source with `"type":"pull-request"`, `"extensionId":"pstdio.github"` and the canonical PR URL as its ID.

## Connect GitHub in the browser

1. Open **Project Settings → Extensions**, install **GitHub** and open its **Connections** section.
2. Select **Configure access** to [install Prompt Studio Connect](https://github.com/apps/prompt-studio-connect/installations/new) on the repositories you choose. Your organization may require an administrator to approve access.
3. Select **Connect**. Copy the code shown in Prompt Studio, select **Open sign-in in browser**, then enter the code on GitHub and authorize **Prompt Studio Connect**. Only use a code from a sign-in you started.
4. Return to the project. Open a linked pull request or CI run to see its current status.

The app reads pull requests, checks, commit statuses, Actions and repository metadata on GitHub.com. GitHub limits access to what you and the app can both read. Prompt Studio keeps the credentials on this host for your account and project. **Disconnect** removes the local grant. To revoke access on GitHub, use [Authorized GitHub Apps](https://github.com/settings/apps/authorizations).

## CLI and live evidence

GitHub is an optional extension. Install it from PSX in your project on a host with extension API 0.6.8 or later. The default project composition includes both GitHub openers. Projects with custom `resourceOpeners` can copy the two `pstdio.github` entries from the [default project composition](https://github.com/pufflyai/prompt-studio/blob/main/packages/pstdio-api/files/default-project-composition.json).

```sh
pst extensions add pstdio.github
gh auth login
pst pstdio.github list
```

Import and ordinary linking work offline. A connected project reads GitHub.com directly. Without a project connection, the extension uses the signed-in GitHub CLI on the host. Other GitHub hosts still require the CLI. The extension uses the local Git origin to discover the default repository. Imported URLs work without a checkout. The list includes up to 20 open PRs and 20 recent runs from the default workspace, plus imported items. Read a PR for its branch, review decision and checks, or a run for its latest attempt, jobs and steps.

```sh
pst pstdio.github pull-requests import --url https://github.com/acme/tools/pull/12
pst pstdio.github ci-runs import --url https://github.com/acme/tools/actions/runs/42/job/73
pst pstdio.github pull-requests read --ids '["https://github.com/acme/tools/pull/12"]'
pst pstdio.github ci-runs read --ids '["https://github.com/acme/tools/actions/runs/42"]'
```

## Resource contract

- A `pull-request` or `ci-run` ID is the canonical HTTPS URL. The owner resolves metadata from the host, repository and number. Importing the same ID twice emits only one creation event (`pull-requests.changed` or `ci-runs.changed`).
- Use `commandRef.forExtension({ publisher: "pstdio", name: "github" })` for public commands. Both `read` commands accept up to 100 canonical IDs. Each result contains current evidence or an error. Concurrent requests for the same resource in a project share a read. No check results or logs are stored.
- `pull-requests.find-merged` accepts up to 100 branches. Planner can migrate existing GitHub review links to result relationships. A link alone cannot verify delivery.
