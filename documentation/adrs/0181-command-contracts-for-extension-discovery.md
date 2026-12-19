# Command contracts for extension discovery

Proposed: 2026-10-06

Status: Proposed

## Context

A dashboard can call a known data source by name. It cannot list all enabled
commands that answer a query. Only the host sees the project runtime snapshot.
A separate registry extension would have to duplicate that snapshot and keep it
current across installs, reloads and removals. RB 1.A.3 assigns the shared
extension platform to core.

## Decision

An owner publishes a typed contract reference. Each provider declares the
contracts its commands implement. The host matches qualified IDs against the
same project snapshot used for execution. A contract needs no registration or
running owner. Webviews declare one discovery grant per contract and refresh
after a project metadata change. Existing command execution rules still apply.

## Alternatives

Free-form tags cannot express parameter or result types. A new contribution kind
would duplicate command validation and middleware, and could break exhaustive
switches in extensions. A dashboard-only registry would exclude hooks and agents.

## Consequences

Any extension can publish a contract under RB 1.A.4. The host checks a supplied
parameter schema when loading each provider. TypeScript checks results during
development. Authors must share the same definition and choose a new ID for a
breaking change. Discovery neither negotiates versions nor verifies returned data.
Existing host registries remain independent. See [Shared contracts](../references/extensions/0002-manifest-and-installation.md#shared-contracts).
