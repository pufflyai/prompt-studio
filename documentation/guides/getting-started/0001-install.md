# Install Prompt Studio

Install the desktop app, or install only the `pst` command-line tool. Both run the same Prompt Studio on your computer.

Prompt Studio is in alpha. Try new builds and new extensions in a project you can throw away.

## Install the desktop app

Download the app from [prompt.studio](https://prompt.studio). The site offers the build for your computer. Every build is also listed on the [GitHub releases page](https://github.com/pufflyai/prompt-studio/releases).

| Computer | File to download |
| --- | --- |
| Mac with Apple silicon | `Prompt-Studio-<version>-darwin-arm64.dmg` |
| Mac with an Intel processor | `Prompt-Studio-<version>-darwin-x64.dmg` |
| Linux x64 | `Prompt-Studio-<version>-linux-x64.deb`, or the portable `.zip` |
| Windows x64 | `Prompt-Studio-<version>-win32-x64-Setup.exe` |

The app includes the `pst` command. You do not need Bun, Node.js, or a separate CLI download.

- On macOS, drag the app to Applications and open it from there. After you create your first project, the app offers to add the `pst` command at `/usr/local/bin/pst`. If you choose **Install**, macOS asks for your password in a window that says "osascript wants to make changes." If you choose **Not Now** or cancel the password window, the app does not ask again. Choose **Prompt Studio → Install pst Command…** when you want `pst` in Terminal.
- On Linux, the `.deb` package installs the app and `/usr/bin/pst`. For the portable `.zip`, extract it to a folder whose path has no spaces, then run `prompt-studio` from that folder. The portable build does not add `pst` to your terminal. Agents in Prompt Studio can still run `pst` when your terminal cannot.
- On Windows, run the Setup installer. It does not need an administrator password. It adds `pst` to your `PATH`. Close and reopen your terminal before you use it.

Check the command:

```sh
pst --version
```

If an older `pst` is already installed, the app keeps it. Remove the other installation, then install the command again from the app. Run `command -v pst` on macOS or Linux, or `where.exe pst` on Windows, to see which one runs.

The desktop app, `pst`, and the `@pstdio/sdk` package share one version number. Extensions check a separate extension API version. If you build extensions, read [App, SDK, and extension API versions](../../references/extensions/0014-api-versioning.md#app-sdk-and-extension-api-versions).

### Open a link from another app

When you open a `pst://extension-resource/…` link that includes a `projectId`, your computer can launch Prompt Studio or bring its window forward. The project must be available on this device, except for a link from a team invitation, which offers to download the shared project. The link opens through the project's configured resource opener.

Previously saved dashboard URLs with a `pstdio://` resource parameter still work. For a direct link from another app, use `pst://`.

The macOS app, Windows installer and Linux `.deb` register the link scheme. The portable Linux `.zip` does not. Some apps block custom links or ask for confirmation before opening them.

### Update the app

On macOS and Windows, the app checks for updates when it starts and every four hours. After an update has downloaded, **Update available** appears on the left of the status bar. Choose it and confirm the restart to install the update. Choose **Later** to keep working. You can move the update widget using the status bar’s alignment controls. To check now, choose **Prompt Studio → Check for Updates…** on macOS or **Help → Check for Updates…** on Windows.

Linux has no built-in updater. **Help → Check for Updates…** opens the page of the newest release for your update channel. Update the `.deb` with your package manager, or download a new portable build.

### Choose an update channel

On macOS and Linux, the desktop app can follow one of two update channels:

- **Stable** installs released versions. This is the default.
- **Nightly** installs a signed build of the latest `main` branch. A new nightly is published once a day when `main` changed. Nightlies can have bugs, and they run new database migrations on your data.

Choose the channel in **Settings → Workbench → Update channel**, or run:

```sh
pst update-channel nightly
pst update-channel stable
pst update-channel        # prints the current channel
```

`pst update-channel` reads and saves the setting through the Prompt Studio runtime, so it needs the runtime running. It does not work when auto-start is turned off and no runtime is running.

The choice belongs to this computer. The app never installs an older version. If you switch from Nightly back to Stable, the app keeps the nightly build until a newer stable release is out. Windows always follows Stable.

## Install only the command-line tool

If you have [Bun](https://bun.sh), install the `pstdio` package globally:

```sh
bun add --global pstdio@latest
pst --version
```

The package installs two names for the same command: `pst` and `pstdio`.

The package's `pst` launcher is a small Node.js script that starts the Prompt Studio binary for your platform, so Node.js must also be on your `PATH`. If `pst --version` prints `env: node: No such file or directory`, install Node.js, or use the desktop app, which includes `pst`.

To follow nightly builds of the command-line tool, install `pstdio@nightly` instead. Each GitHub release, stable or nightly, also has an `install.sh` that installs that release.

## Start Prompt Studio

Open the desktop app, or run:

```sh
pst
```

`pst` starts Prompt Studio in the background and opens the dashboard in your browser. It prints the dashboard address. To print the address without opening a browser, run `pst --open-browser false`.

The dashboard only answers on the loopback address that `pst` prints, such as `http://127.0.0.1:<port>`. It refuses other host names and other machines on your network.

The desktop app and `pst` share one background runtime. They show the same projects. See [runtime commands](../../references/cli/0003-setup.md) for how the runtime starts and stops.

Next, [open a project](0002-open-a-project.md).

*Updated at: 2026-10-18*
