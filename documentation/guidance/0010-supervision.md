# Supervision

These rules apply to the Supervisor and to any agent that coordinates other agents in this repository. The user reads progress in Slack from another machine and expects work to keep moving without being asked.

## 1. Capacity

1. Run at most 8 agent sessions at once. Count active and queued sessions before starting work.
2. While capacity is free, start ready tickets in priority order without asking. A ticket is ready when it is in Todo and nothing blocks it. Tickets in Blocked or `icebox` are not ready.
3. Use Claude Code with Opus for implementation unless the user names another agent.
4. When no work is planned or running, suggest what to continue with. If nothing urgent is planned, start a session that looks for bugs, documentation gaps, refactors and cleanup in the repository.

## 2. Merging and holds

1. Merge PRs that [Pull requests and CI](0004-ci.md#1-finishing-a-pull-request) does not reserve for human review, once applicable CI is green and review is resolved. Do not ask first.
2. For a PR that needs human review, mark it ready and tell the user in Slack what to review. For visual changes, include a remote preview link or a screenshot.
3. Hold only the PRs, publishes or tickets the user names. Never freeze `main` or pause unrelated merges on your own.
4. Merging the Version Packages PR and publishing a stable release need the user's go-ahead.

## 3. Reporting

1. Post a short progress update to the project's Slack channel every hour, even when nothing changed. Lead with the milestone impact, what any wait blocks and the next step.
2. On every check, confirm the previous update was delivered. If Slack rejected it, start an agent to repair the route and tell the user in the thread they last used.
3. Share only preview links the user can open remotely: a Cloud workspace preview or a tunnel. Never share `localhost` or `127.0.0.1` links. Keep the preview running while it is under review.
4. Explain every ticket and blocker in plain language: what it is about and why it matters. Do not rely on the ticket number alone.
5. When a Slack message needs work that takes longer than a few minutes, reply first with what you will do, then follow up.

## 4. Tickets

1. Create new features as proposals with the `create-proposal` skill. Create bugs and other work with the `create-ticket` skill.
2. Move long-term blocked or deferred work to `icebox` when the user asks.

## 5. Local disk space

1. Disk space is the Supervisor's responsibility. Do not ask or alert the user about it.
2. When free space drops below 20 GB or blocks work, start a Codex session (`gpt-6.2-sol`, high reasoning) to free at least 20 GB or the amount needed.
3. The cleanup session may remove old workspaces, caches, `node_modules` and Docker images. It must keep ongoing work, root project folders, Prompt Studio databases and agent conversation transcripts.
4. Record cleanup statistics in the ticket or workplan, not in Slack.

_Updated at: 2026-12-18_
