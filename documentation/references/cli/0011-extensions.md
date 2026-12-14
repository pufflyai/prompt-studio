# Extensions

Install extensions, share package files and request compatible updates from a linked project.

## Install and update

~~~bash
pst extensions add pstdio.notes
pst extensions update pstdio-notes
pst extensions check
~~~

All host channels use the PSX registry at `https://base.prompt.studio/psx`.
Every publisher follows the same installation, compatibility and permission rules.
Use a full `publisher.name` ID; installation does not require membership in a
host catalog. The Extensions view discovers published releases from the registry.
Ordinary installs select the newest compatible stable release and skip withdrawn
versions. Initial recommended tools use exact release versions and hashes recorded
when the host was built. Only Prompt Studio Skills, Home, Sessions and Onboarding ship with the host, using those same verified packages and the normal installer.

Those four starter tools work on first launch without downloading code. Other extensions need a network connection or an explicitly imported package.
Failed installs preserve the working copy. Installed extensions work offline.
Older shipped hosts retain their own release's distribution behavior.

The Extensions Upgrade action uses the same update path. Each
extension shows its own version. Explicitly selected Git origins and local
development folders keep their chosen source.

For a catalog entry with a known Git source, explicitly choose a development branch
with `pst extensions add planner --branch my-branch`. The branch uses that catalog's
Git source. Ordinary installs continue to use PSX. For registry-only extensions,
install a local development folder instead.

## Extension packs

PSX packs group extensions under a normal versioned package. Choose a work area during onboarding or install a pack from the command line.

~~~bash
pst extensions add pstdio.code
pst extensions add pstdio.planning
~~~

Onboarding lists the individual tools included in the selected work areas. Shared tools install once.
Even with an older Coding pack, install Artifacts and Skill Browser separately from Extensions. Existing installations stay in place.
The Extensions page lists individual extensions only. Upgrading a pack installs newly added members. Removing it keeps its members and their data. A failed member install can be retried.
Publish your own pack with `pst extensions publish ./my-pack`; declare members
in its [extensionPack manifest field](../extensions/0002-manifest-and-installation.md#extension-packs).

## Publish an extension

Log in to your Prompt Studio account, claim an available publisher namespace, and
create a credential scoped to that namespace:

~~~bash
pst login
pst extensions publisher register alice
pst extensions publisher create-token alice
pst extensions publish ./my-extension
~~~

The manifest must declare `publisher: "alice"`, a name, an immutable semantic
version, and a compatible `engines.pstdio` range. The command prepares and validates
an archive, runtime and Contributions preview before publishing. Preparation runs
in a child with a private home and without inherited publishing or account
credentials. Credentials are saved privately under the Prompt Studio home; the
command prints their ID and file path, never the secret. CI can supply the same
namespace-scoped credential through `PSX_PUBLISH_TOKEN`. Use `--registry` to select
another registry and `--credential-file` for an explicit credential file.

Anyone with an authenticated account can claim an unused namespace. Its owner
can create and revoke publishing credentials. Existing historical namespaces
require operator verification before ownership recovery. A credential can publish,
add previews and runtimes, or withdraw releases only within its namespace.
There is no special `pstdio` publishing or installation path.

~~~bash
pst extensions publisher revoke-token alice <credential-id>
pst extensions withdraw alice.notes 1.0.0
~~~

Withdrawal prevents new selection and keeps installed copies working. Published
package, preview and runtime bytes are immutable; publish a new version to change
an extension. Stable installs exclude prereleases. Namespace registration and token
management need the account manager and PSX versions implementing publisher identity.

## Export a ZIP

```sh
pst extensions export ./my-extension --out-dir .
```

This writes `<publisher>.<name>-<version>.zip` and prints its path. The default source and output folders are the current folder. Export uses the same manifest validation and `files` selection as packaging. It excludes dependencies, Git files, ignored files and its previous ZIP output and package archives. A broken entry point or a symbolic link prevents export.

You can also open an installed extension's details and choose **Export extension** above **Danger zone** to download its ZIP.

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

*Updated at: 2026-12-11*
