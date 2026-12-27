# Extension management

Install, enable, and manage the tools in your workbench.

## What extension management gives you

Every tool in Prompt Studio is an extension, including the first-party ones such as Planner, Notes, Reports, and Pages. You choose which tools each project uses. Installing makes an extension available. Turning it on is a choice per project, and each project keeps its own settings and data for it.

An extension has a scope. A user extension is installed once for your user and can be turned on in any project. A repo extension lives in one project folder, under `.pstdio/extensions/`, and belongs to that repository.

New projects start with Home, Onboarding, Sessions, and Prompt Studio Skills. Onboarding enables the agent harnesses and tool groups you select. Choose **Coding** to enable Terminal and Workspaces. Other optional tools stay off unless you select their group or enable them in Extensions, even if they’re already installed on this device.

## Manage extensions in Prompt Studio

Open **Extensions** from the footer of the sidebar, press **Alt+Shift+O** (Option+Shift+O on macOS), or choose **Browse extensions** on the project's **Home** page.

- **Installed** lists the extensions installed for this project or your user. Use the switch next to one to turn it on or off for this project. Turning it off removes its tools from this project; it does not uninstall it.
- **Available** lists tools published on PSX. If PSX is offline, you may see cached results. Use **Retry** to refresh. Choose **Install** to install one and turn it on for this project.
- **Upgrade** appears on a row when a newer compatible release exists. **Upgrade all** upgrades every eligible row.
- **Reload** appears when the source folder of a local extension changed. It checks the new version and uses it. If the check fails, the previous version keeps running.
- Drop an extension folder or select **Install extension → Install from folder…** in the drop box to install it in the scope its manifest declares. The folder is the one that holds the extension's `package.json`.
- **Link folder**, offered after **Install from folder…**, keeps following a folder someone else edits, such as one shared through OneDrive. Prompt Studio runs its own copy, and the folder's later changes appear as **Upgrade** on the row, which shows **Shared folder**. **Install** adds a copy that does not follow the folder.
- Choose **Install extension → Install from GitHub…** and paste an HTTPS repository URL. Only the URL is required. Leave the revision and folder blank to search the entire default branch. Select **Find extensions**, then choose the package by its ID and path. Review the commit, destination and any copy being replaced. Approve only code you trust. GitHub installs stay at that commit through **Upgrade all**. To change revisions, repeat the install.

Choose an extension to see its details. Expand a category under **What’s included** to browse commands, shortcuts, views or skills. Use the copy button beside a command to copy its CLI invocation. Available extensions show a preview when the publisher provides one. You can still install an extension without a preview.

**Project access** shows declared webview capabilities and requested environment variable names when available. **Configure** opens the extension’s settings when it has a settings page. **Source** lets you copy the extension ID, registry address or folder path when available.

Open **Manage installation** to export or delete an installed extension. **Delete extension** removes its files. Review which projects are affected before confirming. To stop using it in one project, turn off its switch instead.

To share an extension, open its details and choose **Copy link**. The link opens that extension in the same project.

- To [connect a service](0014-privacy-and-safety.md), open **Settings → Extensions** and choose the tool. Select **Connections** if it has several pages. Choose **Connect** next to the service and enter what it asks for.
- For fields in a **Credentials** group, enter the value and save changes. To forget a saved value, click **Remove** next to its field and save.
- To manage schedules across extensions, open **Settings → Project → Automations**.

From the terminal, run these inside a linked project folder:

```sh
pst extensions add pstdio.planner
pst extensions add https://github.com/acme/bookmarks
pst extensions add ~/extensions/my-extension
pst extensions add ~/OneDrive/Extensions/team-tool --link
pst extensions update
pst extensions check
```

`add` installs from PSX, GitHub or a folder and turns the extension on for the project. With `--link`, it follows the folder as **Link folder** does. `update` installs the newest compatible release of managed extensions. `check` validates a local source or the installed extensions. `pst extensions dev <path>` watches a local folder and reloads the extension when it changes.

## Manage extensions from your tool

A tool can read and change the project's extensions through `ctx.extensions`. `ctx.extensions.list()` returns the project's installed extensions, including disabled ones, and the catalog. `ctx.extensions.install(installNames)` queues catalog extensions for this project and returns without waiting for the installation. Onboarding uses this to install the tools a person picks.

Each extension declares the extension API versions it supports in `engines.pstdio` in its `package.json`. Prompt Studio loads it only when its own extension API version is in that range.

## Learn more

- [Add tools](../getting-started/0003-add-tools.md) installs and tries a first-party tool.
- [Extensions](../concepts/0002-extensions.md) explains scopes, loading, and trust.
- [CLI extensions](../../references/cli/0011-extensions.md) covers install, update, and packaging commands.
- [Manifest and installation](../../references/extensions/0002-manifest-and-installation.md#installing-and-updating) describes upgrade, reload, and dependency installs.
- [Project extension management](../../references/extensions/0003-command-and-process-api.md#project-extension-management-api-031-on-main) describes `ctx.extensions`.


## Export an extension

Open an installed extension’s details and choose **Manage installation → Export as ZIP** to download a ZIP containing its shareable files. Agents can use `pst extensions export <folder> --out-dir <folder>` for the same archive format. Export respects the manifest’s `files` list and ignore rules; dependencies, package archives, and the same ZIP from a previous export are excluded.

*Updated at: 2026-12-15*
