# Extensions

Install extensions, share package files and request compatible updates from a linked project.

## Install and update

~~~bash
pst extensions add pstdio.notes
pst extensions update pstdio-notes
pst extensions check
~~~

Stable builds use the PSX registry at `https://base.prompt.studio/psx`. They
select the newest released extension version their extension API supports,
independently of the app version. Withdrawn releases are skipped. A refused
package or failed install keeps the working extension. Installed tools keep
running when the registry is unavailable. Built-in defaults can bootstrap from
the host's bundled sources without a registry request.

Nightly and development builds retain their pinned Git source selection. Older
shipped hosts keep their own release's default. Reverting a future stable build
to the release-tag default does not change sources already installed from PSX:
they remain usable and keep their recorded registry for updates.

The Extensions Upgrade action uses the same update path. Each
extension shows its own version. Explicitly selected Git origins and local
development folders keep their chosen source.

## Share a package

~~~bash
pst extensions pack ./my-extension --out-dir .
pst extensions add ./alice.notes-1.0.0.tgz
~~~

The package name contains its full extension ID and version. Packages include
the extension manifest and runtime files. Use the manifest's files list to choose
what to share. Dependency installation and extension validation happen before
replacement.

## Run extension commands

~~~bash
pst alice.notes list
pst bob.notes list
~~~

The namespace is the extension's full publisher and name. A deprecated name-only
namespace works while exactly one enabled extension uses that name. Ambiguous
names fail and list the full-ID choices. Extension commands use their full publisher-qualified namespace. The API 0.5.0 release removes extension-defined global shortcuts such as `pst tickets`; use `pst pstdio.planner` instead.

*Updated at: 2026-12-09*
