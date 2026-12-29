# Manual desktop checks without local target hardware

The **Verify Windows installation and update** Actions workflow can check signed
Setup installation, the installed Squirrel updater, and project preservation on
a fresh Windows Server runner. See [Windows signing](windows-signing.md) for its
inputs and limits. The interactive desktop checks below cover the remaining
consumer Windows behavior.

Use a remote desktop on the target architecture. The computer you connect from can be an Apple Silicon Mac. Run the checks inside the remote machine.

- Windows: use an x64 Windows desktop or cloud PC. Microsoft [Windows App](https://learn.microsoft.com/en-us/windows-app/get-started-connect-devices-desktops-apps) connects from macOS. Choose a desktop image with a graphical session and permission to install applications.
- Intel macOS: use a hosted Intel Mac with a graphical login and administrator access. Confirm the processor before booking; a provider's generic “Mac” plan can be Apple Silicon. [MacinCloud documents remote desktop access](https://support.macincloud.com/support/solutions/articles/8000079292-how-to-connect-to-macincloud-dedicated-server-using-rdp).

An ARM Windows VM running the x64 application, or Rosetta on an Apple Silicon Mac, can provide extra compatibility checks. Neither measures startup on the native x64 machines required by the release gate.

## Confirm the machine

On Windows, open PowerShell:

```powershell
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, OSArchitecture
Get-CimInstance Win32_Processor | Select-Object Name, Architecture
```

The operating system must be 64-bit and the processor architecture must be `9` (x64).

On the remote Mac, open Terminal:

```sh
uname -m
sysctl -n machdep.cpu.brand_string
sw_vers
```

Require `x86_64` and an Intel processor. Record the OS version and machine type with the results.

## Get the matching build

Use the commit and artifact named in the change request or PR. GitHub Actions readiness artifacts contain test results, screenshots, and redacted traces; they are evidence, not installers. Download an installer only from a run that explicitly supplies a desktop candidate or from the official GitHub release.

Release candidates and published releases are different. An unsigned Windows development package can check application behavior, but it cannot prove trusted installation or the signed update path. Do not record it as a passed release check.

For a Windows development artifact, extract the entire ZIP to one directory, keep its `resources` directory beside `Prompt Studio.exe`, and run that executable. Follow the application checks below and record installation, signature, and update checks as pending.

For the Intel diagnostic artifact named in the report, extract the downloaded ZIP, then extract `pstdio-intel-diagnostic.tar.gz` with `tar -xzf pstdio-intel-diagnostic.tar.gz`. Open `Prompt Studio-darwin-x64/Prompt Studio.app` in Finder. This is the signed app used by the native checks. Run the signature checks below against that app's actual path. It can prove application behavior, but it does not prove DMG installation or an update.

Download the Intel `darwin-x64` DMG or the Windows `win32-x64-Setup.exe` from the same published version. Compare its SHA-256 with that release's checksum file. A candidate from Actions is not a published release; record candidate acceptance separately from publication evidence.

```powershell
Get-FileHash .\Prompt-Studio-VERSION-win32-x64-Setup.exe -Algorithm SHA256
Get-AuthenticodeSignature .\Prompt-Studio-VERSION-win32-x64-Setup.exe |
  Format-List Status, StatusMessage, SignerCertificate
```

```sh
shasum -a 256 Prompt-Studio-VERSION-darwin-x64.dmg
```

Windows release signatures must report `Valid`. After installing on macOS, verify the application:

```sh
codesign --verify --deep --strict --verbose=2 '/Applications/Prompt Studio.app'
xcrun stapler validate '/Applications/Prompt Studio.app'
spctl --assess --type execute --verbose=2 '/Applications/Prompt Studio.app'
```

## Install and use the app

Use a fresh test account or a disposable remote machine. Keep the account through the update check.

1. Install through the DMG, Windows Setup installer, or Linux DEB and launch from Finder or the Windows Start menu. Record the installer behavior and the version shown in About.
   On macOS, open the DMG and check its window in light and dark appearance, on a Retina and a non-Retina display if available. The background must be sharp, the app and Applications icons must sit on each side of the arrow, and their labels must be readable. Drag the app onto Applications and record what Finder shows during the copy. Repeat the drag to see the replace prompt, then cancel it. Cancel a copy while Finder shows progress and confirm no partial app is left. On a standard (non-admin) account, record Finder's permission prompt or error. Open Applications from the DMG window and launch the installed copy.
   On macOS, move the app to Applications before opening it. Confirm that the first launch asks for nothing. Create a first project. When the app then explains the `pst` command, choose **Install** and confirm the password window shows the app's reason. Then run `command -v pst` and `pst --version` in Terminal. Confirm the command is `/usr/local/bin/pst` and matches About. On a second fresh account, create a first project, choose **Not Now**, and confirm that no password window appears, the app still works, and opening another project or relaunching does not ask again. In an agent session on that account, run `command -v pst` and expect the app's `Contents/Resources/bin/pst`. Then choose **Prompt Studio → Install pst Command…**, cancel the password window, and confirm no error appears. Retry and confirm it succeeds. Keep a separate CLI at that path in another check and confirm the app preserves it.
   On Windows, install with Setup, then open a new PowerShell and Command Prompt. Run `where.exe pst` and `pst --version`; expect the desktop installation’s stable `bin\pst.cmd` and the version shown in About. Keep an existing user PATH entry containing `%USERPROFILE%` and confirm setup preserves it. Uninstall after the update check and confirm only the desktop command and its PATH entry are removed.
   On Linux, install the DEB, then run `command -v pst` and `pst --version`; expect `/usr/bin/pst` and the desktop version. Reinstall the DEB and confirm the command still works. Uninstall and confirm its link is removed. Repeat with an independent command at `/usr/bin/pst` and confirm installation and removal preserve it.
2. Confirm the startup screen and workbench appear. Create a test project and check that the default extensions load.
3. Use Switch project to create a second project and return to the first. Right-click its name and choose Open in new window. Verify each window can switch projects independently.
4. Create a ticket and a workspace. Edit and save a small file. Open a terminal and run a command that prints the working directory.
5. If an agent is installed, confirm it appears in the harness selector and run a short session. On Windows, launch the app from the Start menu after installing the agent so the test exercises the user's normal executable search path.
6. Quit the app through its native menu. Confirm any active-work prompt is accurate, confirm stopping that test work, and check that the app exits.
7. Relaunch from Finder or Start. Confirm the project, ticket, file contents, and tabs persist. Repeat after signing out and back in.
8. Save screenshots and the exact build, OS, CPU, and observed results in the change request report. Record a failure at the step that produced it.

For the background-runtime check, use the CLI bundled with this exact desktop build. On macOS it is `/Applications/Prompt Studio.app/Contents/Resources/bin/pstdio`. On Windows it is `resources\bin\pstdio.exe` inside the installed application's directory. Open that directory from the running application's location, rather than guessing a versioned installation path.

Run that executable with `--version`, then with `serve` while the desktop is open. Quit the desktop, run it with `projects list`, and confirm the same project is still available. Reopen the desktop, then run it with `close` to stop the runtime. Startup diagnostics include `desktop-runtime.log` beside `runtime.json` in the Prompt Studio home; each new runtime launch replaces that file.

Remote desktop video latency is not a startup measurement. Use the `benchmark-*.json` records in the native Playwright `packaged-benchmarks.json` report for cold workbench, startup-window, and recovery timing.

## Test the updater

This requires two different, compatible signed versions on the target platform. A first Windows release has no earlier published Windows build, so a published-to-published check is possible only after a second Windows release exists. Record that gap explicitly; an unsigned package pair does not close it.

1. Install the older signed version and create the test data above.
2. Record its About version and the bundled CLI version.
3. Choose **Check for Updates…**. Confirm it checks and downloads the newer version. Once the download finishes, verify that **Update available** appears as a left-aligned status widget with the `arrow-down-to-line` icon. Move the widget with its alignment controls and verify the chosen placement survives reopening.
4. Choose **Update available** and confirm the restart prompt opens. Choose **Later** and reopen the prompt to confirm the widget remains available. Choose **Restart** or press **Y**. If the app asks about active work, confirm stopping the test work. Verify the app reopens automatically.
5. Confirm About and the bundled CLI both show the new version and all test data survives.
   On macOS and Windows, also run `pst --version` through the installed terminal command. On Windows, confirm it still works after Squirrel removes the previous version folder.
6. Verify the updated application signature. On Windows, also verify the bundled `resources\bin\pstdio.exe` signature. On macOS, rerun the three application checks above.
7. Check for updates again. Confirm the app reports that it is current.

Keep the older installer and test account until the results are reviewed. When finished, remove only the disposable test machine or account and its test data.
