# Independent core extension releases

Core extensions have their own versions and changelogs. The host, SDK, UI,
workbench and desktop keep their shared stable release policy. SDK and UI can
also publish [packages-only previews](0014-sdk-ui-previews.md).

Every extension uses the same PSX publishing, installation and update contracts.
The host bundles exactly four starter tools: Prompt Studio Skills, Home, Sessions
and Onboarding. Release builds embed their verified published source archives and
matching prepared runtimes, so first launch works offline. Every other extension
is downloaded separately. Installed tools keep working offline. Explicit local
folders and Git sources retain their chosen origins.

Source and PR builds prepare those four tools from the selected checkout using
the ordinary package/runtime preparation tools. `build:all` defaults to the native target for these builds; an explicit
`PSTDIO_BUILD_PLATFORM_PKG` must also select the native target. Stable and nightly builds require qualified published PSX runtimes for
each target and fail when they are missing. The API container uses the same seed
format; its `PSTDIO_EXTENSION_SEED_MANIFEST` points to the four packaged archives.

During SQLite qualification a development checkout can contain starters that
require extension API 0.7. The development build prepares all four checkout
sources for the SQLite pilot. For the default 0.6.8 host it also embeds the
pinned, verified PSX releases of Sessions and Onboarding when their checkout
sources require 0.7. This build needs registry access. Both sets run offline.
A build with `PSTDIO_EXPERIMENTAL_SQLITE=1` prepares only the pilot set.
Stable and nightly releases keep using the shipping host's registry packages.

A fresh pilot install and an upgrade exercise different paths. An installed
extension can still appear in the project inventory when its prepared runtime
targets the previous API. The registry only offers upgrades to a higher
version. Two development bundles with the same version cannot exercise this
path. For a conversion rehearsal, use a test registry with distinct versions
and a compatible runtime for each API. Check the project's extension
diagnostics and execute a command before and after restarting the host.
The packaged SQLite test uses a local registry and reads and updates a
setting written by the previous version.

Code and Planning are normal published extension packs. Their `extensionPack`
manifest lists are the source for onboarding's work-area selections. Other
publishers can publish packs with the same public commands. See
[extension packs](../../references/extensions/0002-manifest-and-installation.md#extension-packs).

See the [public publishing and installation commands](../../references/cli/0011-extensions.md).
The `pstdio` namespace uses those same commands and scoped credentials.

## Check release status

From a clean checkout of main with the pinned Bun version, run

~~~bash
bun run --cwd scripts release:status:extensions
~~~

This read-only command compares each eligible local package with PSX. It reads
pending Changesets and checks registry metadata without downloading runtimes.
Set `PSTDIO_EXTENSION_REGISTRY` to check a different registry.

- **Version** means a Changeset is pending. The Next column shows the planned version.
- **Publish** means the checkout version is missing from PSX.
- **Review** flags a withdrawn version, a checkout behind PSX or a package that changed without a Changeset. Check the packed files before deciding whether to add a Changeset.
- **Repair** means the archive matches but the preview, metadata or a runtime needs a backfill.
- **Current** means the version, source digest and required registry entries match.

Local edits to packaged files affect the comparison. Use the merged version commit
for publishing, even if a later commit has the same version number.

## Release a fix

Add a Changeset for each changed extension and merge it to main. Version
Extensions reads all pending extension entries, updates the shared extension
version PR and submits its checked commit to the merge queue after CI passes.
Host entries in mixed Changesets remain pending. A failed check leaves the PR
open. After fixing the cause, run Version Extensions on main to retry.

Release Extensions compares the previous and new main commits when extension
manifests change. It publishes only stable version increases from that exact
merge. New manifests need a subsequent version bump or an explicit first
publication. Source changes at an unchanged version never trigger a release.

### Version selected extensions manually

For a selective release, in a clean workspace
based on main, pass the full PSX IDs for the extensions you want to version.

~~~bash
bun run --cwd scripts release:version:extensions pstdio.session-browser pstdio.onboarding pstdio.skills
~~~

Open a version PR with the generated versions, changelogs, and lockfile updates.
Every selected extension needs a pending Changeset entry.
Changesets consumes the selected extension entries and leaves all remaining
entries for their own releases, including entries in the same changeset file.
Core stable, nightly, and SDK/UI preview versioning have their own scope. The next
host release notes include each extension whose version changed since the
previous host release.

The compatibility check discovers releasable extension manifests outside the
host fixed group. It also typechecks against the first stable SDK supported
by each term in engines.pstdio. If that API has no stable SDK, it uses a
supporting published preview, preferring one within the extension's SDK dependency
range and otherwise using the first supporting preview.
It reads API versions from SDK registry metadata and uses host tags only for
older SDKs without that metadata. Fetch stable host tags before running it:

~~~bash
bun run --cwd scripts verify:published-extensions
~~~

If code uses an API absent from that baseline, raise the manifest's minimum to the
first API that provides it. A declaration with no published supporting SDK cannot
publish yet. A range for which no SDK shipped adds no baseline. Publishing an SDK
preview does not add that API to existing hosts.

## Publish to PSX

To retry a failed publication, dispatch Release Extensions on main
with the same PSX IDs and the full merge SHA in `merge_sha`.

~~~bash
gh workflow run release-extensions.yml --ref main \
  -f extensions=pstdio.session-browser,pstdio.onboarding,pstdio.skills \
  -f source_sha="$merge_sha"
~~~

The source commit must include the selected-release tooling. For versions merged
before the tooling landed, use a later main commit with identical extension
archives. Leaving both inputs empty scans all eligible releases on main.

The workflow checks those releases against published dependencies and packs
them. The Linux x64 runner generates a single versioned JSON Contributions
preview from the typed extension declaration for each selected release. A
separate job publishes the artifacts and holds the publish credential. Run the
workflow manually from main. A retry with the same IDs and SHA skips complete releases and can backfill a
missing preview when the package digest still matches. Published package and
preview bytes are immutable. When only catalog metadata is missing, publication
uses `--source-only` to refresh it from the identical archive. Preparation runs natively for every CLI platform in
`scripts/embed.json`, including both Linux and Windows architectures. Each runner
publishes its runtime variant through the same public CLI. The matrix uses
[GitHub's supported runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

Preparation builds the host SDK and UI packages before extracting previews or
runtime bundles. A fresh checkout contains their source but not the distribution
files used by the extractor. These builds and all extension verification stay in
the preparation job, without the publishing credential. A selected publication
starts after all six runners agree on each requested version and source digest.
The workflow then verifies the source archive, contribution preview, and all six
runtime downloads in PSX.

PSX accepts stable and prerelease semantic versions without build metadata.
Ordinary stable selection excludes prereleases. A host bootstrap may pin an exact
compatible prerelease and digest.

## Deploy PSX

The release workflow verifies the PSX container alongside the manager and relay
and publishes it to GHCR. On first publication the job pushes a verified image
under `bootstrap` so the PSX package exists. If GHCR creates it private, the
release stops before npm publication. Make the package public in its settings
and rerun the release. Pin the verified
release digest in the production Terraform configuration alongside the manager
and relay. The module creates a private PSX bucket, database and runtime login,
routes the service under psx_path, and runs its migration before deployment.

Add psx to the module's services and supply psx_secrets through secure
operator configuration. Without psx in services, the module creates no PSX
bucket, database or app service. The S3 credentials
must grant access to the package bucket. Runtime requests use the service login;
only the migration job receives the database owner login. Set `PSX_ACCOUNT_ISSUER`
to the trusted account manager origin, including its path prefix. PSX verifies
short-lived audience-bound publisher identities through its `/api/auth/jwks` keys;
device credentials never go to PSX.

For an existing namespace, verify its owner account ID and provision ownership
through the generic operator migration input `PSX_PUBLISHER_BOOTSTRAP`, a JSON array:

~~~json
[{"namespace":"example","ownerIssuer":"https://accounts.example/manager","ownerSubject":"verified-account-id","tokenEnv":"EXAMPLE_PUBLISH_TOKEN"}]
~~~

Provide the referenced credential through secure operator configuration. The input
is optional and supports every namespace equally. Existing ownership cannot be
reassigned by a restart; revoked credentials stay revoked. After migration, owners
manage credentials through the public CLI. Never infer ownership from a package,
embed credentials in images, or allow the old global token to authorize all
namespaces. A deployment's legacy `PSX_PUBLISH_TOKEN` can be migrated as a credential
scoped to its verified namespace. The release workflow repository secret must hold
that same scoped credential. No default namespace or ownership is created by code.

Check `/health`, `/api/catalog`, and `/api/<publisher>/<name>/versions`. Host builds
bake a qualified PSX origin and immutable bootstrap release identities. All channels
use that flow; there is no automatic Git fallback during an outage. Installed copies
keep their recorded registry, data and settings.

## Move existing installs

On a registry host, a Git install whose repository URL and folder match the
historical catalog entry is host-managed. Its next Upgrade installs the newest
compatible PSX release and keeps its files and settings. Git installs from any
other repository or folder, and local folder installs, keep their own source.

Project files do not move. 0.46 starts every device with an empty database, and
each extension starts fresh under `.pstdio/extension-storage/<publisher>.<name>/`.

## Withdraw a release

Send an authenticated POST to /api/<publisher>/<name>/<version>/withdraw.
The version stays in metadata and its package remains immutable. New installs and
upgrades skip it. Installed copies keep running. Publish a new version to replace
a broken release.

## Validate delivery

~~~bash
bun run build -- --scope pst-dashboard --scope pst-api --include-dependencies
bun run --cwd scripts build:host
bun run --cwd services/psx test:integration
E2E_PSX_REAL_SERVICE=1 bun run --cwd packages/e2e test:packaged:cli src/packaged/packaged-independent-extensions-smoke.p2.test.ts src/packaged/packaged-prebuilt-extension-upgrade.p1.test.ts
./dist/pstdio extensions install-browser
E2E_PSX_REAL_SERVICE=1 bun run --cwd packages/e2e test:packaged:browser src/packaged/packaged-independent-extensions.p2.spec.ts
~~~

The packaged smoke packs a Notes fixture with the compiled CLI, installs it,
publishes a newer version, upgrades it and runs its full-ID command. The host
binary and version stay unchanged. Its portable HTTP fixture checks the host
contract; E2E_PSX_REAL_SERVICE=1 runs that scenario against the production
PSX image with isolated PostgreSQL and S3. The `E2E_` options survive the
unit-test preload, which removes runtime `PSTDIO_` settings. Set
`E2E_PSX_TEST_IMAGE` to reuse a verified service image; otherwise the fixture
builds it from the checkout.

Before stable hosts switch, seed the registry with Release Extensions from
main and verify catalog coverage against the intended host checkout:

~~~bash
bun scripts/release/verify-psx-catalog.ts https://base.prompt.studio/psx
~~~

Qualification requires a runtime variant for every initial tool on every CLI
platform, and verifies native runtime downloads. Source-only bootstrap can fetch
large dependency trees. Include the installer, host, source archives, runtimes and
any remaining dependency downloads when proving the RB 14.A.2 download limit;
moving bytes out of the host does not waive it.

Repeat the packaged UI and CLI install and upgrade checks against deployed PSX
with the runtime override. Include an existing registry install with existing project data
and settings. Confirm installed tools still work when the registry is
unreachable. Record the registry address, image digest, publication run,
catalog coverage, unchanged host version, and changed extension version.
Keep the workflow run and pilot results in the rollout ticket's Activity.
If preparation fails, no publication has taken place: repair the failure, merge
the repair to main, then dispatch Release Extensions again. A healthy service or
a passing isolated fixture does not qualify an empty deployed catalog.

GitHub (`pstdio.github`) is an optional PSX extension. Publish it through Release Extensions and verify that it appears in the public catalog. It stays out of default installs and bundled sources.
