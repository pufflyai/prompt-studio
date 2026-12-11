# Team management design proposal

Interactive Canvas: `team-settings.canvas.tsx`, export `TeamManagement`.

Reference: [Linear's member roster](https://linear.app/changelog/2022-07-14-guest-accounts) and [member actions](https://linear.app/docs/members-roles). Adapt the avatar/name-first rows, aligned role column, subtle separators and contextual actions to Prompt Studio's shared theme. No reference artwork or branding is copied.

The Cloud group and selected-team model remain. Members, Projects and Managed extensions use one stable page structure. Team selection is a heading control instead of a parameter row. Members and projects are collections; bounded extension requirements continue to use ParamEditor. The proposal shows the surrounding Settings navigation for context. It introduces no card containers.

Explore tabs, search, invitations, removal, ownership offers, project creation/access and extension requirements. Canvas controls select owner/member, no-team, loading and failure states; switching these resets the fixture. All actions affect local synthetic data only. No account requests, package publication, filesystem access or production imports from this folder.

This is a design preview, not acceptance evidence for the Cloud backend. Copy, folder selection, joining, ownership acceptance and network recovery remain simulated. Production implementation must retain its current confirmation, busy, stale-selection and authority guards. Owner-only actions remain owner-only; members retain project-access management. No API or schema changes are proposed, so the design remains compatible with core PR #2836.

Product intent: RB 1.A.2, RB 4.A.4, RB 4.A.8 and RB 4.A.10. Build from the repository with `bun x pstdio-canvas build --root extensions/pstdio-cloud`. Generated builds are ignored and must not be committed.
