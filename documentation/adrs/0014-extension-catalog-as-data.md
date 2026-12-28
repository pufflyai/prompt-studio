# ADR 0014: Extension catalog as data

Proposed: 2026-08-28

Status: Accepted.

## Context

The host once shipped a JSON catalog with Git origins, release refs and defaults.
Operators could replace that list with local or signed remote catalogs.
After PSX took over publication, the second list still influenced discovery,
first launch and upgrades. A matching name could suggest the wrong origin
for an unpublished copy.

## Decision

Use PSX as the sole catalog so that all publishers share release compatibility,
integrity, previews, installation and update rules (RB 1.A.4, RB 12.A.11 and
RB 12.A.15). Cache discovery results by registry and extension API version.
When no matching cache exists, offer retry. Bundle verified PSX source and
runtime packages for Home, Sessions, Onboarding and Prompt Studio Skills
so that first launch works offline (RB 14.A.2).

Accept explicit folders and HTTPS GitHub repositories alongside PSX IDs.
Inspect GitHub metadata without executing extension code. Installation requires
approval of one URL, commit, folder and identity. Record the approved revision
in the existing `<url>@<commit>#<path>` source reference. Review replacements
against the installed files and affected projects.

## Consequences

The installed source determines update eligibility. Git copies stay pinned,
local folders keep their existing ownership and only verified registry installs
follow PSX updates. No startup rewrite or Git fallback is needed. A publisher
name alone cannot establish trust. Private project publications and runtime
contribution snapshots remain separate.

Operators with a custom catalog must move to a [private registry](../references/extensions/0002-manifest-and-installation.md#use-a-private-registry)
before discovery resumes. Scripts need a full PSX ID or a direct source.
Explicit GitHub installs require Git and repository access on the host.
This trades branch aliases and automatic Git updates for explicit approval
of each revision. Automatic project-folder discovery remains a separate
[trust decision](0059-trust-step-for-repo-extensions.md).
