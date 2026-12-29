# scripts/

Build, verification, and release scripts for the pst CLI binary.

Run `bun run --cwd scripts <name>`. The complete script list is in `package.json`.

```
scripts/
├── embed.json              Allowlist consumed by build + verify
├── test-setup.ts           Preloaded by every package's bunfig.toml
├── build/                  Compile + bundle the binary
├── verify/                 Smoke tests against the built artifacts
└── release/                Versioning, publishing, changelog, checksums
```

## `embed.json`

`embed.json` lists the files that Bun includes in the compiled `pstdio` binary.
The build fails when a listed file is missing or when an unlisted file appears
under a checked root.

```jsonc
{
  // Generated trees included via directory globs.
  // Pattern must end with `/**` (only suffix glob is supported).
  "globs": [
    "packages/pst-dashboard/dist/**",
    "packages/pst-db-migration/drizzle/**",
    "packages/pst-db-migration/vendor/**",
    "extensions/pstdio-planner/**",
    "extensions/pstdio-skills/**"
  ],

  // Curated one-off files listed explicitly.
  // Every path must exist; the build fails otherwise.
  "files": [],

  // Roots scanned for "stray" files: any file under one of these roots that
  // is not in `files` causes the build to fail. This catches accidental
  // commits to e.g. packages/pstdio/files/ that would otherwise ship silently.
  "noStraysIn": [
    "packages/pstdio/files"
  ],

  // Per-platform binaries that `verify-packages.ts` expects to find.
  "platformBinaries": [{ "pkg": "cli-darwin-arm64", "bin": "pstdio" }, ...],

  // Build targets used by `build-all.ts` to cross-compile.
  "buildTargets": [{ "target": "bun-darwin-arm64", "pkg": "cli-darwin-arm64", "bin": "pstdio" }, ...]
}
```

## Adding a new bundled file

1. Add one-off files to `files`, or add a tree to `globs` when the whole directory ships.
2. Run `bun run --cwd scripts build:host` and verify the manifest contains it.

## Adding a new build target

1. Add the entry under `buildTargets` (used by `build/build-all.ts`) and
   `platformBinaries` (used by `verify/verify-packages.ts`).

## Extension lockfiles

The host installs catalog extensions outside this workspace, from their Git
sources. Each extension under `extensions/` in the catalog ships its own
`bun.lock`, so the host installs only its runtime dependencies instead of
downloading every development dependency.

After changing an extension's dependencies, run
`bun run --cwd scripts release:extension-lockfiles:sync`. `verify:lockfile`
fails when a lockfile is missing or its dependency ranges differ from the
extension's `package.json`.
