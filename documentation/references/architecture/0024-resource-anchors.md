# Resource anchors

Resource anchors are directed links in one project. Endpoint identity is project ID, extension owner, local kind and resource ID. The host owner is `pstdio`. Labels, shorthands, icons and metadata are reference details. They do not change identity or grant content access.

## Public operations

`ctx.resources.addAnchors(resource, anchors)` adds a batch atomically. Repeating the same pair and details does nothing; changing its role or details updates the edge. Omitted role means `context`; other roles are `primary`, `source`, and `result`.

Host source rows must exist in the current project. On PGlite, mutations lock that row and update its timestamp
in the same transaction, only when an edge changes. Missing, deleted and foreign host sources are
refused. Generic and deprecated session/workspace methods share this rule. Identity fields repeated
in legacy details do not make an otherwise identical link count as changed.

`ctx.resources.removeAnchors(resource, refs)` removes an atomic batch. Missing edges are no-ops. Owner validators receive the operation, canonical endpoints and role before an explicit change. They return `{ allowed: true }` or `{ allowed: false, reason }`. Declare the command with `defineResourceKind({ id, validateAnchors: command.ref })`. Validators must belong to the resource owner and cannot mutate links through their context.

`ctx.resources.listAnchors({ resource, direction?, role?, cursor?, limit? })` returns `{ items: [{ source, target }], nextCursor? }`. Default direction is `outgoing`; `incoming` and `both` read the same edges. The limit defaults to 50 and is between 1 and 100. Batches contain at most 100 refs. Queries use canonical endpoint ordering; cursors are opaque. Continue with the same resource, direction and role. Queries do not resolve content and keep working with unavailable refs.

Omitted projects use the current project. Host kinds infer `pstdio`. Inside extension contexts, declared kinds prefer the calling owner. Otherwise a single enabled declaration can supply the owner. Ambiguous kinds need explicit owners. Explicit foreign projects and host records belonging to another project are rejected.

Installed but disabled owners block explicit mutations. Uninstalled owners allow removal and reject addition. The host runs both owners' validators before writing any row. The PGlite host accepts unresolved extension endpoints. The SQLite pilot has additional requirements for the records that hold the links.

## HTTP and client

The SDK client exposes `client.resources.addAnchors(projectId, resource, anchors)`, `removeAnchors(projectId, resource, refs)` and `queryAnchors(projectId, input)`.

All three use authenticated POST routes under `/v1/projects/:projectId/resource-anchors`: `add` accepts `{ resource, anchors }`, `remove` accepts `{ resource, refs }`, and `query-page` returns a page of matching anchors.

## CLI

```sh
pst resources link --from '{"type":"item","id":"one","extensionId":"example.notes"}' --to '{"type":"item","id":"two","extensionId":"example.art"}' --role result
pst resources links --resource '{"type":"item","id":"two","extensionId":"example.art"}' --direction incoming
pst resources unlink --from '{"type":"item","id":"one","extensionId":"example.notes"}' --to '{"type":"item","id":"two","extensionId":"example.art"}'
```

The CLI uses the SDK client. `--project-id` defaults to the current project's configuration. Query output is JSON, including any next cursor.

## SQLite pilot for extension API 0.7

A link between two extension records lives in the source record's declared
`refs` field. Both records must exist when adding the link. An indexed reverse
lookup supports incoming queries. Listing links needs no call to the destination
extension's resolver.

A link between an extension item and a session or workspace lives on the item.
The shared record stores the local endpoint's type and ID. Separate direction
flags preserve an opposite link when one direction is removed. Links between
local history entries and links from those entries to their project stay in
private history. The host resolves ownerless Planner ticket references before
saving them.

Host edits run under a per-project lock. After the edge write succeeds, the host
updates the source timestamp in `app.db` before publishing changes. Repeating an
identical edit leaves the timestamp and event stream unchanged. The Records file
and `app.db` commit separately. If the process stops between commits, read the
edge directly to recover the current link state.

## PGlite storage and lifecycle

`resource_anchors` has one composite key for project and both endpoints. Its primary index supports outgoing queries; a reverse index supports incoming queries. Dedicated columns own endpoint identity and role. Details preserve labels and metadata; repeated identity fields in legacy details do not affect equality. The migration backfills known workspace/session anchors and drops the old columns. Legacy `anchors_json` read fields are computed from indexed outgoing edges. Legacy methods remain during the ordered rollout.

After a real committed change the host publishes `resource_anchor_events` with `{ id, projectId, operation, items }`. Consumers refresh views for both source and target. Legacy workspace/session rows also refresh. Resource creation writes initial links in its transaction. Workspace deletion removes both directions in its transaction. Project deletion cascades. `ctx.resources.removed(ref)` cleans up links before publishing the committed removal fact and skips validators.

External storage cannot share a host transaction. A racing link can outlive deletion. Owners and views must treat unresolved endpoints as unavailable, keep the stored ref visible, and permit removal. Disabling an owner preserves its edges.

Reusable dashboard link controls and their command remain available for explicit view composition. Resource identity alone does not add an action to the shared header. View-owned ticket and session placements follow in a separate PR. See [ADR 0061](../../adrs/0061-project-resource-anchors.md) and the [canonical resource requirements · RB 15.A.1](../../requirement-book/book.json).

## GitHub pull requests

The [GitHub extension](../../../extensions/github/README.md) owns PR identities and fresh remote evidence. Planner links ticket resources to PRs through this service. Context links are reference material; result links can supply implementation evidence only when the submitted head and Git delivery destination match. Legacy PR links migrate into result relationships before their old representation is removed. Unavailable or partially migrated links cannot prove a delivery.

Generic links have no chronological ordering. Planner matches new result links to the submitted revision and requires compatible merge evidence. Migrated links preserve their known original order in relationship metadata. No second PR-link collection is maintained.
