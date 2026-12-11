# Team management design proposal

Interactive Canvas: `team-settings.canvas.tsx`, export `TeamManagement`.

Reference: [Linear's member roster](https://linear.app/changelog/2022-07-14-guest-accounts) and [member actions](https://linear.app/docs/members-roles). Adapt the avatar/name-first rows, aligned role column, subtle separators and contextual actions to Prompt Studio's shared theme. No reference artwork or branding is copied.

The Cloud group and selected-team model remain. The first header row has the team selector on the left and Invite members plus the overflow menu on the right. Create/join and member-only leave actions live in that menu. A separate stable tab tray contains Members, Projects and Managed Extensions, with the shared expandable Search on the right. A plain DataTable follows: no saved views, Filter or Display controls, heading counters, surrounding cards or explanatory footer labels.

Projects has one row per project. Each row's Manage members action opens the compact searchable resource modal; there are no member groups, global Project access or Create project buttons. Managed extensions shows Extension, Version, Publisher and Required columns. Member rows retain contextual actions.

Explore tabs, search, invitations, removal, ownership offers, project membership and extension requirements. Project membership uses the shared resource Palette: compact one-line identities, name/handle search, keyboard navigation and persistent selection checkmarks. The owner remains locked. Canvas controls select owner/member, no-team, loading and failure states; switching these resets the fixture. All actions affect local synthetic data only. No account requests, package publication, filesystem access or production imports from this folder.

This is a design preview, not acceptance evidence for the Cloud backend. Copy, folder selection, joining, ownership acceptance and network recovery remain simulated. Production implementation must retain its current confirmation, busy, stale-selection and authority guards. Owner-only actions remain owner-only; members retain project-access management. No Cloud API or schema changes are proposed, so the design remains compatible with core PR #2836.

Product intent: RB 1.A.2, RB 4.A.4, RB 4.A.8 and RB 4.A.10. Build from the repository with `bun x pstdio-canvas build --root extensions/pstdio-cloud`. Generated builds are ignored and must not be committed.


This revision previews an unreleased additive `DataTable.showToolbar` and controlled `DataTable.search` APIs, plus the public `ViewSearchField` export. Build and link the workspace UI for this isolated preview, without changing production dependency ranges:

```sh
bun run --cwd packages/ui build
bun link --cwd packages/ui
bun link --cwd extensions/pstdio-cloud --no-save @pstdio/ui
bun x pstdio-canvas build --root extensions/pstdio-cloud --force
```

A fresh build is required after linking so the preview resolves the workspace UI. Production adoption must use the released UI version and its declared dependency range. Existing shared table callers keep their toolbar and local search when the new props are omitted. Provider-backed tables retain provider search precedence.
