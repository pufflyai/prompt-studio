# Package Boundaries

Prompt Studio keeps package ownership explicit so shared packages do not absorb
app, runtime, or packaging concerns. The source of truth for mechanical rules is
`scripts/verify/verify-boundaries.ts`, with the layer map and rule tables in
`scripts/verify/boundary-rules.ts`. Update this document with any intentional
layer-map change. Private packages use explicit export subpaths and have a
per-package export limit.

Cross-package native editor integration tests live in `packages/e2e`. They may
start the real `pstdio-api/app` host and use the Workbench session helpers
from `pstdio-dashboard/testing`.

## Bundled presentation ownership

Home, Workspaces, and Cloud are optional presentation extensions. The catalog supplies
ready-to-use defaults; their identities are not required to keep a project usable.
Core owns workspace records, execution, account services, synchronization, and extension
management independently of these tools.

Project composition stores an explicit default page and resource-opener bindings in
core's existing synced project information. The default is an ordinary resource-free
page. Openers return normal navigation targets independently of data ownership.
Names, paths, navigation order, and workspace capability-to-page decisions belong to
tools. Missing contributions leave the existing empty workbench and recovery controls.

The catalog supplies editable defaults. Enabling or disabling a tool preserves an
explicit project choice and the shared workspace/session records. The alpha host
removes old presentation aliases and selectors together with their callers. Deprecated
SDK reference exports remain during migration; removing them is a separate breaking change.
See [project composition](../extensions/0004-contribution-api.md#configure-project-composition).

## Layers

1. **Contracts and utilities**
   `pstdio-sync-contracts` defines private blind synchronization wire schemas,
   canonical JSON fingerprints and current storage authoring inputs. Its only
   package export depends on Zod and Web Crypto. Its scripts retain a shared
   isolated PostgreSQL/object-storage test runner; this is not a runtime export.
   It imports no host, SDK, UI, database implementation or provider code. Its consumers, such as `pstdio-sync`, `pstdio-db`,
   `pstdio-api`, `pstdio-relay`, and `pstdio-account-manager`, declare their own
   dependency and layer-map edge. `pstdio-api-contracts`
   consumes its identity and exact-target schemas for local environment bindings;
   it adds no host or provider dependency to the synchronization package.

   `pstdio-api-contracts`, `pstdio-file-types`, `pstdio-theme`, `pstdio-paths`,
   `pstdio-logging`, `pstdio-wt`, `pstdio-db`, and
   `pstdio-storage` define stable contracts, file-type metadata, paths, logging,
   Git, persistence, and filesystem storage primitives.
   `pstdio-storage` reuses asset reference types from `pstdio-sync-contracts`
   and does not depend on `pstdio-db`. They do not
   depend on SDK, UI, workbench, dashboard, or API host packages.
   `pstdio-theme` owns browser-free palette conversion for the extension runtime
   and UI importer. UI bundles its implementation and public types; it is not
   a published SDK contract.
   `pstdio-db` also consumes synchronization contracts for durable document state,
   current-record projections and encrypted record-stream persistence. Its development-only
   SDK dependency lets query conformance tests compare real SQL behavior with the
   public in-memory storage helper. Runtime DB source never imports the SDK; the
   boundary checker restricts this edge to test and fixture source.
   The private `pstdio-sync` package owns the production, runtime-neutral record
   and text engines. Its root entry owns shared storage ports; records, text,
   transient presence, encryption, relay and append-only logs have separate entry points. Module
   dependency checks keep text and presence independent of host and editor code.
   The seven exports are module contracts, not individual internal file exports.
   It accepts storage adapters; `pstdio-db` supplies the durable local adapter.
   [Sync modules](0026-synchronization-contracts.md#sync-modules) defines each owner.

   The private `pstdio-diagnostics` package owns the bounded performance capture,
   recording and evidence summaries shared by desktop and benchmark drivers. It
   depends only on payload contracts. Callers supply native process observations;
   it imports no Electron, UI, database or client code. Desktop, CLI and E2E
   declare their own dependency on it. Native sampling stays in the host.
   It also owns process-local operation spans and asynchronous origin context.
   `pstdio-db`, `pstdio-extensions` and `pstdio-api` depend on this primitive to
   publish bounded query measurements and preserve command, route-pattern and
   background-task origins before asynchronous queueing. This adds no database,
   API or extension-runtime dependency to the diagnostics package. Backend
   monitoring extensions consume the documented Node diagnostics channel and
   own their bounded subscription lifetime.

   The private `pstdio-benchmarks` package owns benchmark measurements, suite membership,
   sampling, budget policy and shared browser helpers. It has no workspace dependencies.
   Packages with benchmarks declare it as a development dependency. `pstdio-scripts`
   also declares it as a development dependency so priority dispatch and CI coverage
   use the same suite registry. Production entry points do not import it. Its root
   export provides shared tooling; the writer-only entry avoids loading other helpers.

   `storage-scale-fixture` is a private test utility with no workspace dependencies.
   The scale benchmarks in `pstdio-sync`, `pstdio-db` and `e2e` declare it as a
   development dependency. Production entry points do not import it. Its shared
   generator keeps the same workload across layer and compiled-runtime diagnostics.

2. **Public authoring SDK**
   `@pstdio/sdk` exposes extension and client authoring APIs. Runtime or host
   contracts shared with the API live below it in `pstdio-api-contracts`, not in
   API packages. The SDK and workbench declare `pstdio-sync-contracts` as a build
   dependency and inline its types and schemas into their public packages.
   Workbench bundles `pstdio-sync/text` for its browser replica. It is a private
   build dependency and is inlined into runtime and type output.
   The SDK's Bun-only `testing/bun` entry bundles `pstdio-records`, including the
   real SQLite replica, so extension tests use the same grouped writes, indexes
   and outcomes as the durable host. Browser entry points do not load SQLite.
   The private `pstdio-api-contracts/testing` module owns shared memory assets,
   activity, repository-file and context defaults. Both SDK testing and private
   Legacy fixtures consume those helpers without depending on each other's engine.

3. **Extension runtime**
   `pstdio-extensions` owns extension discovery, metadata normalization, bridge
   contracts, and package artifacts. The dashboard Workbench module owns the adapters for extension metadata.
   Its process bridge consumes the browser-safe `pstdio-records/positions` module
   without importing the SQLite engine. Runtime and dashboard tests declare
   `pstdio-legacy-import` only as a development dependency for their explicit
   Legacy fixtures; product runtime source cannot consume that edge.

   [Accepted preparation ownership](../../adrs/0147-share-extension-preparation-and-retain-accepted-revisions.md)
   adds six private module contracts: `preparation-client` owns queue/lifecycle transport,
   `preparation-server` owns worker dispatch/events, `preparation-command` owns host-spawned
   child transport, `preparation-worker` owns runtime preparation tasks, `prepared-cache`
   owns artifact leases/maintenance, and `revision-dependencies` owns pure input collection
   and hashing. They support the API's worker composition without importing the whole
   runtime or starting another worker. The pure input module is also safe in a fresh
   compiled inspector. The package has exactly eighteen export entries.

   The private `pstdio-psx` service consumes the runtime's distribution subpath
   for package validation. It owns PostgreSQL release metadata and S3 package
   storage. It does not import API host packages. E2E fixtures drive its production
   image through HTTP to check delivery to a packaged host.

4. **API host**
   `pstdio-api-runtime-host` and `pstdio-api` own runtime execution and HTTP/API
   orchestration. They consume contracts and extension runtime packages, but they
   do not import public SDK authoring-only types. API integration tests declare
   `@pstdio/sdk` as a development dependency to verify the public HTTP client
   against the real routes. Production API code does not import the SDK.

   `pstdio-api/extension-input-inspector` is the third private API export. It owns the
   private digest-only compiled command and imports pure revision inputs. The CLI invokes
   it before application boot; importing the app entry would load unrelated host code.
   `pstdio-api/extension-watch-worker` is the fourth private export. The compiled CLI
   uses it to start the macOS process that owns extension file watches before it loads
   the API or opens a database.

   The API extension feature owns the scheduler and its cron backend.
   The Records host consumes `pstdio-records` and `pstdio-records-sync` for its
   selected new-version services. Its real relay integration tests declare
   `pstdio-relay` as a development dependency. These tests use isolated services;
   the relay is never loaded into the packaged API runtime.

   Host tests use fake harnesses, such as the one from
   `writeProvisionHarnessExtension` or `workbench-fixture`. They never load the
   real harness extensions. Each harness tests its own process handling, and the
   `harness_cli_support` job tests it against the real CLI.

   A host package that loads another workspace package from source in its tests
   declares it as a development dependency, without importing it. Pull request
   CI then runs those tests when the loaded package changes. `pstdio-api`
   declares `workspaces`, `pstdio-base-themes`, `pstdio-planner`,
   `pstdio-skills` and `workbench-fixture`.

5. **Primitive UI**
   `@pstdio/ui` owns reusable React primitives, visual components, theme tokens,
   editor widgets, and command form fields, value normalization and dynamic option loading
   through `./command-form`. Workbench supplies contextual resource defaults and custom
   host selectors; extensions resolve their own localized labels and command references.
   UI owns terminal-specific React UI through its `./terminal`
   subpath. UI packages consume public terminal contracts through `@pstdio/sdk`
   and bundle shared table field helpers from `pstdio-api-contracts` rather than
   depending on deprecated SDK host helpers. Its private `/collections` entry groups pure
   table and history helpers without importing the Bun host kernel. They must not own router wiring, React Query fetching policy, dashboard
   project/repo concepts, or host persistence policy.

6. **Workbench**
   The private `pstdio-dashboard` Workbench module owns the core contracts, layout, renderers,
   persistence, and adapters for extension metadata. Dashboard modules import it through
   `src/workbench/public/`. Dashboard-local imports from `src/workbench/` stay inside
   that directory. The Workbench model
   depends on its own Workbench layer and uses plain TypeScript for implementation.
   The import check rejects `@pstdio/ui`, `@pstdio/ui-core`, `@chakra-ui/react`,
   `@pstdio/sdk/extensions/react`, `react`, and `react-dom`, including subpaths and
   type-only imports. See [RB 1.A.3 and RB 1.A.4](../../requirement-book/book.json).

7. **Product apps and tests**
   `pstdio-dashboard`, extensions, clients, and
   `e2e` compose lower layers into product workflows. They must import workspace
   packages through declared package dependencies and package exports.

   The private `@pstdio/desktop` client may consume the public runtime lifecycle
   subpath from `pstdio`, path/logging utilities, and `@pstdio/ui`. It shares
   local performance payload schemas and extension webview URL grammar with the
   dashboard and API through `pstdio-api-contracts`. These contracts keep host
   validation and attribution consistent without importing host services. It must not
   import API domain services, database packages, or another client.
   Its packaged Electron tests declare `workbench-fixture` as a development
   dependency and resolve its package root for installation through the public
   extension API. The fixture is not part of the desktop runtime bundle.

   `e2e` declares the extensions and `workbench-fixture` it installs at runtime,
   and the `pstdio-dashboard` it builds and serves, as development dependencies. It
   imports named test helpers from `pstdio-dashboard/testing`. The declarations let the
   package graph treat a change to one of them as an e2e change. A scoped pull
   request then only lints the e2e package. The e2e jobs run in the full CI stage
   on `main`, or on a pull request labeled `ci:full`; see
   [CI scope · RB 12.A.1](../../requirement-book/book.json).

   Its compiled device-command test declares `pstdio-relay` as a development
   dependency and starts the exported live hub. This exercises the deployed
   relay's frame limits and encrypted routing with two packaged runtimes.

   Its manual relay reference workload also composes the public `pstdio-db` and
   `pstdio-sync-contracts` exports. These are development dependencies for isolated
   fixture databases and transport measurements. It never opens the user's database.

   The private `canvas-tests` package owns component browser interactions and
   their Canvas servers. It builds this repository's canvases with `pstdio-canvas build`
   and type-checks every canvas file with its owner's settings. It declares `@pstdio/ui`,
   `pstdio-dashboard`, and `pstdio-scripts` as development dependencies.
   Canvas sources stay with those owners. It does not depend on the API, database,
   CLI, or `e2e`. It uses `pstdio-benchmarks` for startup measurements and sample counts.
   App E2E never starts or builds Canvas.

   `e2e`, `canvas-tests`, and `@pstdio/desktop` declare the private `pstdio-scripts`
   workspace as a development dependency. Their Playwright configs use its `./testing`
   entry to share registry selection and report metadata. Product runtime code
   does not import this test helper.

8. **Packaging glue**
   `pstdio` may include generated packaging glue for compiled runtime artifacts.
   The CLI consumes runtime and capability contracts directly from
   `pstdio-api-contracts`, rather than deprecated SDK host exports.
   The host embeds verified starter packages and their prepared runtimes.
   PSX supplies published releases and their metadata (RB 12.A.11).
   Cross-package relative imports are only allowed for the
   generated embed manifest allowlist enforced by the boundary checker.

Git workspace policy belongs to `extensions/pstdio-workspaces`, which consumes only
public SDK workspace, process and managed-directory facilities. The host retains
identity, permissions, readiness, session cancellation and generic provider
lifecycle coordination. Its legacy `pstdio.worktree` ID maps to the installed
`pstdio.workspaces.workspace-type.git` contribution; it has no built-in Git
creation or cleanup path. Shared Git diff and merge services remain in core.

The API declares Notes and Planner as development dependencies for the isolated
checkpoint save-handler proof. Their source handlers are test inputs, not runtime
imports. This lets the package graph select that proof when a handler changes.

## Services and infrastructure

`services/` holds the code of deployable services: the relay, the account
manager, and the telemetry library they share. The relay and the account
manager each keep their source, migrations, and Dockerfiles in their own
folder. `infra/` holds only deployment and environment setup, such as Docker
Compose files and the reusable DigitalOcean Terraform module in `infra/terraform/`. Prompt Studio's own environments and secrets live in a separate repository. The relay's test and local Compose files live in `infra/relay/`.
`infra/local/` is the local development stack and the example extensions it
installs. Service code does not belong in `infra/`.

## Shared relay

The private `pstdio-relay` workspace lives under `services/relay/`. It is a separate
service, not part of the local API host or the CLI bundle. It consumes the shared diagnostic adapter, the private
`pstdio-sync-contracts` blind wire schemas in `src/protocol/`. Integration fixtures use
private `pstdio-sync` encrypted document clients. Its production
access verification uses only the database-free `pstdio-account-manager/access` entry;
the relay receives public issuer/audience/JWKS trust, without the manager database role, signing secret or device credentials. Isolated integration fixtures may
use the manager's operator exports to create disposable accounts and devices. Relay
integration tests import the manager's OAuth and device fixtures through
`pstdio-account-manager/testing`. Production
modules have no grouped conformance implementation. It must not import the API
host, UI, clients, database implementation, or prototype. PostgreSQL persistence
belongs to the relay; the real local adapter belongs to `pstdio-db`.
See the [relay development guide](../../guides/development/0006-relay.md)
for isolated storage fixtures and container checks.

## Service diagnostics

The private `pstdio-service-telemetry` workspace under `services/telemetry/` has no
workspace dependencies. Manager and relay use it to send fixed diagnostic codes
with deployment tags to the selected EU destination. It never consumes content,
authentication material or local host APIs. It is excluded from the CLI bundle.
See [service diagnostics](../../guides/development/0010-service-diagnostics.md).

## Account authority

The private `pstdio-account-manager` workspace lives under `services/account-manager/`.
The admission service uses `pstdio-logging` with stdout for container diagnostics.
The manager consumes the shared diagnostic adapter and the merged `pstdio-sync-contracts` identity and canonical JSON
contracts. It owns a separate private PostgreSQL database/role and imports no
relay content implementation, local API host, SDK, UI, client or extension code.
It is not part of the CLI bundle. Its authenticated HTTP service and the relay's
access check must preserve that authority boundary. See the
[account authority guide](../../guides/development/0007-account-manager.md) and
[ADR 0124](../../adrs/0124-separate-account-authority-from-content.md).

## Rules

- No workspace package cycles.
- No cross-package relative imports except explicit generated packaging
  allowlists.
- No imports from `clients/*`, by relative path or by package name.
- tsconfig `paths`, including inherited ones, stay inside the package. A non-extension package may map a
  declared workspace dependency to its source (the SDK and workbench builds bundle
  their private dependencies). Extensions may not map anything outside their
  package, so they type-check against the released SDK they declare.
- Every layer-map allowance matches a declared dependency. Remove an allowance
  when the package stops declaring it.
- Private packages have at most two `exports` entries by default. `pstdio-account-manager`
  has three for operator access, token verification, and isolated service tests. `pstdio-api`,
  `pstdio-api-contracts`, and `pstdio-extensions` have frozen higher limits.
  `pstdio-sync` has exactly seven owned module exports, including the approved
  append-only logs API. New module contracts require an explicit architecture
  change; internal files do not receive separate exports. The check fails when
  a limit is above the current count.
- The dashboard's `src/workbench/model` imports no `@pstdio/ui` specifier, including
  subpaths and type-only imports.
- Every workspace package import must be declared in the importer's
  `package.json`.
- Extensions consume host APIs only through `@pstdio/sdk` and `@pstdio/ui`. Additional workspace dependencies must be listed explicitly in the layer map.
- The private `design-studies` workspace owns motion scenes, the shared kit in `design/motion/kit`, and shader renderers. Project-owned canvas files compile through `@pstdio/canvas`; UI Canvas supplies review controls and explicit version saves through the public extension API. The retired Lab extensions expose only read-only legacy preference exports. Production UI and host packages do not depend on the study renderers.
- Extensions pin `@pstdio/ui` to an exact published version. The pin does not have to match an unreleased workspace version; extension dependency updates ship after the public package release.
- Extensions resolve `@pstdio/sdk` and `@pstdio/ui` from npm, including development dependencies. `bunfig.toml` disables automatic workspace links for plain version ranges; explicit `workspace:` links in core packages still work. `verify:boundaries` checks `bun.lock` for registry entries under every extension in `extensions/`, `.pstdio/extensions/`, and `infra/local/extensions/`. A matching local version must never hide an unreleased API.
- `@pstdio/ui` may not import or declare router or React Query dependencies.
- E2E tests use package exports and declare every workspace dependency they
  import.

The database uses the contract-layer `ResourceRef` type for persisted resource values. The UI library imports the SDK's public serializable control types and adds separate React-node and browser-file variants. These are type dependencies; the UI library still owns no routing, query, or extension-host policy. The SDK declaration rollup includes the private contract types, so installed UI declarations resolve through public packages.

## Canvas authoring tooling

The published `@pstdio/canvas` package owns the canvas file format, preview composition, source indexing, and the `pstdio-canvas` command that builds and watches a project's canvases. It has no application-layer dependencies; React is a peer dependency. Projects, UI packages and repository preview builds use it as development tooling. The UI Canvas extension depends on its released version for the build manifest, frame messages and the nested-frame loader; it never runs the build itself. Published extensions may use its type-only imports inside colocated `.canvas.tsx` examples without declaring a runtime dependency. Runtime imports still require a declared, allowed dependency. Published extension type checks exclude `.canvas.tsx` examples; `bun run --cwd packages/canvas-tests typecheck` checks them through each owner’s `tsconfig.canvas.json` (or the UI examples configuration). This keeps repository examples independent of extension installation and published SDK/UI versions.

The default Terminal tool lives in `extensions/pstdio-terminal` and imports only the public SDK. It owns commands, placement, naming, workspace selection and workspace menu/search contributions. Dashboard owns authenticated native transport and narrow legacy command/layout migration. Workbench owns reusable rendering and presentation lifetimes; the host PTY supervisor remains shared.

Desktop declares Terminal as a development dependency for native scenarios that install the extracted tool from source. This edge is restricted to test and fixture code; packaged desktop runtime code does not import the extension.

The Channels integration tests in `pstdio-scripts` exercise the two installed packages together. Only tests can import its development dependencies `channels`, `channel-slack` and their pinned `@pstdio/sdk`. The two extensions install independently.

The repository-owned `pstdio-scripts/testing` entry groups source-only test policy, fixture selection, and file sharding. API test workers consume its shared allocator as a development dependency; packaged runtime code does not import this test surface.

*Updated at: 2026-12-15*

## Staged SQLite packages

PS-1476 adds three private packages: `pstdio-records` owns the local records
engine, `pstdio-records-sync` owns its production relay transport, and
`pstdio-legacy-import` isolates the temporary PGlite upgrade dependency. Phase 0
has no runtime wiring. See [ADR 0183](../../adrs/0183-local-data-on-sqlite.md) and
[ADR 0184](../../adrs/0184-records-on-items-per-space.md). The normal package-check
CI job discovers their build and lint scripts; test discovery will select their
priority-labelled product tests as implementation arrives.

The Phase 3 port moves the supported legacy database implementation into
`pstdio-legacy-import`. The `pstdio-db` root temporarily forwards to it; its
`/sqlite` export contains only the device-local SQLite core and never imports
PGlite. The dependency points from `pstdio-db` to the importer, never back.
Full application SQLite selection is explicitly refused until Phase 4 replaces
legacy record and core-kind callers. The importer keeps legacy migration assets
and build helpers until the later upgrade and deletion phases retire them.

The Records engine imports shared pure JSON, expression and decimal primitives
from `pstdio-sync-contracts` for bounded read-model compilation and reductions.
That package remains a lower-level leaf in this dependency graph. Extension
declaration normalization uses its pure JSON validator for finite read-model
declarations through the existing `pstdio-extensions` dependency on that leaf.

The staged Records API integration adds explicit module contracts rather than
cross-package file imports. `pstdio-records` has exactly four exports: its engine
and three browser-safe position, query-shape and local-observation modules.
`pstdio-api-contracts` has eight exports including private selected-version host
types and shared test helpers; `pstdio-legacy-import` has five including its
private Legacy memory fixtures. `pstdio-storage/testing` groups disk fixture
paths, and `pstdio-records-sync/testing` groups wire decoding used to verify real
relay state retention. Neither testing module is a public extension API. Private
export limits stay equal to these owned module contracts. Test-only dependency
guards recognize priority-labelled integration files and the repository's
`fixture`/`test-fixture` helper names; other source files retain the runtime guard.
