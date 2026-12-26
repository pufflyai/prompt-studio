# Client and HTTP conventions

The public `@pstdio/sdk/client` uses camelCase JSON, project scope first and bounded pages. The project-scoped extension context also provides `ctx.skills.list()` to discover skills and `ctx.workspaces.listProviders()` to discover workspace providers.

## Pages

Every canonical collection read returns `{ items, nextCursor: string | null }`. A terminal page
always includes `nextCursor: null`. New resource and catalog queries default to 50 items and clamp
the requested size to 1–200. Resource links retain their existing maximum of 100.

| Client method | HTTP route |
| --- | --- |
| `projects.query(input?)` | `GET /v1/projects/query` |
| `workspaces.query(projectId, input?)` | `GET /v1/projects/:projectId/workspaces` |
| `skills.query(projectId, input?)` | `GET /v1/projects/:projectId/skills/query` |
| `sessions.query(projectId, input?)` | `GET /v1/projects/:projectId/sessions` |
| `views.query(projectId, boardId, input?)` | `GET /v1/projects/:projectId/boards/:boardId/views/query` |
| `views.queryOrphaned(projectId, input?)` | `GET /v1/projects/:projectId/board-views/query?orphaned=true` |
| `views.queryBoards(projectId, input?)` | `GET /v1/projects/:projectId/boards/query` |
| `workspaces.queryProviders(projectId, input?)` | `GET /v1/projects/:projectId/workspace-providers/query` |
| `agents.query(projectId?, input?)` | `GET /v1/agents/query?projectId=…` |
| `agents.queryModels(projectId, agentId, input?)` | `GET /v1/agents/:agentId/models/query?projectId=…` |
| `resources.queryAnchors(projectId, input)` | `POST /v1/projects/:projectId/resource-anchors/query-page` |

`ctx.resources.queryAnchors(input)` uses the same required nullable cursor. Use `client.resources.queryAnchors(projectId, input)` over HTTP.

Pass the same scope and filters with each cursor. These are per-read pages, without a stored
snapshot. Project, workspace, skill and catalog pages use stable ID order. New records before the
boundary do not shift later pages; deleted or newly hidden records disappear from later reads.
Session pages keep their creation-time and ID ordering. Saved views keep configured order,
creation time and ID; reordering between reads can change subsequent pages. Removing the boundary
view does not invalidate the cursor. Invalid or foreign cursors restart at the first page.

Saved-view pages include the configured `defaultViewId` separately from the rows. Paging preserves the selected default.

Database collections apply the limit in SQL. Catalog metadata already belongs to the runtime
registry. Catalog pages bound the response and load details for selected entries. Skill pages read
file content only for the selected skills and preserve extension skill precedence over project skills.
This does not add a storage or registry capacity limit; capacity (`documentation/requirements/platform/0010-bound-client-storage-and-isolate-sync-failures.md` in the repository)
owns that separate requirement.

## Project scope and requests

```ts
await client.workspaces.create(projectId, { providerId: "pstdio.worktree", params: { base: "main" } });
await client.sessions.create(projectId, { title: "Review", workspaceId });
await client.projects.create({ name: "Notes", initialWorkspace: { providerId: "pstdio.root", params: { path } } });
await client.projects.update(projectId, { defaultAgentId, defaultAgentModel });
await client.filesystem.createDirectory({ parentPath: path, name: "notes" });
```

Agent queries use the `projectId` parameter. Canonical session attachment references use `fileId`. Follow-up requests use
`questionResponse`, `summaryFromSessionId`, `summaryFormat` and `summaryRole`.

## Response fields

Sessions and workspaces use the shared `ExtensionSession` and `ExtensionWorkspace` contracts.
HTTP session details add transport metadata such as `projectId`, `agentSessionId`, `sessionFileId`
and `params`. `SessionCreateResponse` and `SessionFollowUpResponse` describe canonical responses;
queued follow-ups expose `followUp.queuePosition`. Project and skill details use `ProjectDetails`, `SkillDetails` and
`SkillWithContentDetails` from `@pstdio/sdk/resources`.

Activity responses add camelCase `items` and `nextCursor`; deprecated `events` and `next_cursor`
remain available. Use `eventType` as the filter. The event payload is extension-owned JSON and is
not renamed recursively. The same rule applies to command parameters, provider parameters,
settings, saved-view filters and other user data.

See [the API 0.7 upgrade notes](0014-api-versioning.md#upgrade-to-api-07) for retired operations.

*Updated at: 2026-12-15*
