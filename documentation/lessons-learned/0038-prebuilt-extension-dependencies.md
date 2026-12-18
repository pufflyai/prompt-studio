# Prebuilt extensions inside JavaScript projects

## When to use

- Changing how Prompt Studio refreshes or reloads an installed release.

## Failure

- An empty project `node_modules` directory triggered a rebuild of unchanged release webviews. The release included compiled assets and no local dependencies, so validation failed.
- A package with the same name in the project or Bun cache can also affect dependency discovery.

## Prevention

- Test the installed bundle after removing the dependency tree used to build it. Exercise refresh and reload inside a project with its own packages.
- Check that editing the extension or installing its own dependencies still triggers validation.

## Evidence

- [Release source checks](../../packages/pstdio-api/src/features/extensions/release-working-copy.ts)
- [Refresh and reload regressions](../../packages/pstdio-api/src/features/extensions/prepared-installation.p0.test.ts)
