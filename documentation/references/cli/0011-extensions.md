# Extensions

Install extensions, share package files and request compatible updates from a linked project.

## Install and update

~~~bash
pst extensions add pstdio.notes
pst extensions update pstdio.notes
pst extensions check
~~~

By default all host channels use the PSX registry at `https://base.prompt.studio/psx`.
Every publisher follows the same installation, compatibility and permission rules.
Use the full `publisher.name` ID from PSX. Replace short names such as `planner` or
`pstdio-planner` in scripts with `pstdio.planner`.
Ordinary installs select the newest compatible stable release and skip withdrawn
versions. Initial recommended tools use exact release versions and hashes recorded
when the host was built. Only Prompt Studio Skills, Home, Sessions and Onboarding ship with the host, using those same verified packages and the normal installer.

Those four starter tools work on first launch without downloading code. Other extensions need a network connection or an explicitly imported package.
Failed installs preserve the working copy. Installed extensions work offline.
Older shipped hosts retain their own release's distribution behavior.

The Extensions Upgrade action uses the same update path. Each
extension shows its own version. Explicitly selected Git origins and local
development folders keep their chosen source.

## Install from a folder or GitHub

Run these commands from a [linked project](../../guides/getting-started/0002-open-a-project.md).

~~~bash
pst extensions add ./bookmarks
pst extensions add ~/OneDrive/team-tool --link
pst extensions add https://github.com/acme/bookmarks
pst extensions add https://github.com/acme/tools --branch develop --path extensions/bookmarks
pst extensions add https://github.com/acme/bookmarks --tag v1.2.0 --path .
~~~

A path authorizes installing that copy. The folder must contain the extension’s
`package.json`. Use `--link` to follow a folder on the installation host and offer
later edits as updates. Use `--name` to choose the destination folder and
`--skip-install` to skip dependency installation.

Use an HTTPS GitHub repository URL, optionally ending in `.git` or a slash.
Leave out credentials and browser links to branches or files. Replace commands
such as `pst extensions add planner --branch feature` with the repository URL,
`--branch feature` and the extension’s relative `--path`. Use `--path .` for the
root. Omit the path to search. Select by ID and path if several packages appear.

Choose one of `--branch`, `--tag` or `--commit`. The default is the repository’s
current HEAD. Review the resolved commit, path and destination before agreeing
to run code on that host. Anyone can put a publisher name in a manifest.
The installed copy stays pinned until you repeat the command for another revision.

Without a terminal the command prints candidates and the full commit and exits
unsuccessfully without installing. Review the result and repeat with the exact
commit and `--trust-source`. Include the path for a repository with several tools.

~~~bash
pst extensions add https://github.com/acme/tools --path extensions/bookmarks --commit 8f00b7c170268a8fcbef75918f45cdef34d4a579 --trust-source
~~~

Review the active copy and destination before installing a PSX release, folder, package or
GitHub revision over another copy. Switching to a different folder keeps the
old folder and its changes. Replacing files in the destination affects all
projects that share it. Back up changes you want to keep. Pass `--force`
and confirm. For PSX installs or automation, also pass `--expected-target` with the value from
the conflict. If the destination changed, review again. Project restrictions
still apply. See [source requirements and operator migration](../extensions/0002-manifest-and-installation.md#github-packages).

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

*Updated at: 2026-12-15*
