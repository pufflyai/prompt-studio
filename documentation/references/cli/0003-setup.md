# Runtime commands

These commands start, stop, and inspect the local Prompt Studio runtime: `pst`, `pst serve`, `pst close`, `pst logs`, and `pst diagnostics export`.

The runtime is one background process that serves the API and the dashboard on the same address. Other `pst` commands talk to it.

## Command summary

| Command | Purpose |
| ------- | ------- |
| `pst` | Make sure the runtime is running, then open the dashboard in a browser. |
| `pst serve` | Start the runtime in the background, or keep an existing one running. |
| `pst close` | Stop the runtime. It refuses while work is still running. |
| `pst logs` | Print the end of the runtime log file, or its path. |
| `pst diagnostics export` | Save a diagnostics ZIP even if the runtime cannot start. |

## Automatic start

Most commands need the runtime. Before they run, the CLI looks for a running runtime and starts one when none is found. `pst close`, `pst logs`, `pst diagnostics export`, `pst serve`, `pst extensions install-browser`, and `pst extensions test` skip this step. `extensions add` first looks for a linked project: a folder with `.pstdio/config.json`, in the current folder or a parent folder. Without one, it fails before it starts or contacts the API. That error prints the command to run from your project folder, with the source as an absolute path. Installed-scope `extensions check` does the same. `extensions check <path>` stays local and checks the source with the extension API version built into this CLI.

The CLI finds the runtime through `$PST_HOME/runtime.json`. This file records the runtime's process ID, address, and access token. The CLI checks that the process is alive and answers authenticated requests before it uses that address. Set `PST_API_URL` or pass `--api-port` to use a specific address instead. The CLI starts a runtime for a specific address only when it is on this machine (`127.0.0.1`, `localhost`, or `[::1]`). When an address on another machine does not answer, the command fails with "Cannot reach the Prompt Studio API" and starts nothing.

A started runtime runs on its own and does not keep the terminal that started it. The CLI waits until the runtime answers. It replaces a recorded runtime only when its process is gone and it does not answer. The database also allows only one owner, so two commands that start at the same time cannot both run a runtime.

If the new runtime exits before it is ready, the CLI reports its exit code or signal. If it is still not ready after 15 seconds, the CLI stops it and prints the startup errors and the log path.

## Environment variables

In builds with short setting names, the CLI accepts the `PST_` settings below. Earlier versions use the same suffix with `PSTDIO_`. If both are set, the original name wins, even when empty. Keep the original spelling when sharing settings with older versions. Credentials such as `PSTDIO_API_TOKEN` and `PSTDIO_AUTOMATION_TOKEN` keep their existing names.

Use the original endpoint settings with an existing API, automation or invocation token. An explicit `--api-port`, an existing `PSTDIO_API_URL` or `PSTDIO_API_PORT`, or any of these credentials takes precedence over short endpoint settings. The names `PST_API_TOKEN`, `PST_AUTOMATION_TOKEN` and `PST_INVOCATION_TOKEN` are reserved. They cannot supply credentials. A conflicting value stops startup.

### Runtime state

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PST_HOME` | `~/.pstdio` | Root folder for Prompt Studio state. The database, storage, workspaces, extensions, caches, and logs live here unless overridden. |
| `PST_DB_PATH` | `$PST_HOME/pstdio.db` | Move only the database. To keep a fully separate set of state, set `PST_HOME` instead. |
| `PST_STORAGE_PATH` | `$PST_HOME/storage` | Move only file storage. |

Workspaces always live in `$PST_HOME/workspaces`.

`PST_HOME` must be private to the operating-system account running Prompt Studio. It contains runtime access tokens and saved harness server credentials. On POSIX systems, that account must own its state directory and files so their permissions can be tightened. On Windows, keep the default home under your user profile, or restrict a custom home's ACL to that account before starting the runtime. [POSIX file modes do not restrict Windows ACLs](https://nodejs.org/api/fs.html#file-modes); do not use a shared or publicly readable directory for `PST_HOME`.

### Runtime startup

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PST_API_URL` | address of the running runtime | Use this API address instead of the one in `runtime.json`. |
| `PST_API_PORT` | unset | Port for an automatically started runtime. When unset, the operating system picks a free port. |
| `PST_DISABLE_API_AUTO_START` | unset | Set to `1` when another process manager already runs the API. Commands then fail instead of starting a runtime. |

### Runtime behavior

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `PSTDIO_API_TOKEN` | token from `runtime.json` | Bearer token for authenticated requests to the runtime. |
| `PST_ACCOUNT_MANAGER_ORIGIN` | `https://base.prompt.studio/accounts` | HTTPS account service address used by `pst login`. Set it before starting the host. `--manager` overrides it for one login. |
| `PST_EXTENSION_RELEASE_REF` | public PSX | Set `psx:https://your-registry.example` for a private PSX registry. See [Use a private registry](../extensions/0002-manifest-and-installation.md#use-a-private-registry). |
| `PST_DEFAULT_EXTENSIONS` | Home, Sessions, Onboarding and Prompt Studio Skills | JSON array, or `{ "defaultExtensions": [...] }`. Extensions to install and enable for new projects. Each one installs in the scope its `pstdio.scope` declares. `[]` installs none. |
| `PST_AUTOMATION_RUNS_PER_MINUTE` | `60` | New automation runs accepted per minute, for each caller and project. |
| `PST_EVENT_BUS_BUFFER_SIZE` | service default | Optional positive integer. How many recent sync events the runtime keeps for replay. |
| `PST_LOG_LEVEL` | `error` | Runtime log level. |
| `PST_LOG_PATH` | derived from `PST_HOME` | Log file path. |
| `PST_LOG_TARGETS` | log file | Comma-separated log targets, for example `file,stdout`. |

## `pst`

```sh
pst [--api-port <port>] [--open-browser <boolean>]
```

Finds or starts the runtime and opens the dashboard in a browser. The API and the dashboard share one address. Pass `--open-browser false` to skip the browser. `--api-port` sets the port for a runtime that this command starts.

The command prints the dashboard and API URLs.

## `pst serve`

```sh
pst serve [--port <port>] [--host <host>]
```

| Flag | Type | Default | Description |
| ---- | ---- | ------- | ----------- |
| `--port` | `number` | `0` | Port for the runtime. `0` lets the operating system pick a free port. |
| `--host` | `string` | `127.0.0.1` | Address to bind to. The background runtime accepts only `127.0.0.1`. |

The command returns once the runtime is ready and prints its address. If a runtime is already running, `pst serve` keeps it. A runtime started by the desktop app stays running after the app quits, without a restart.

## `pst close`

```sh
pst close [--force]
```

- If no runtime is running, prints `Runtime is not running.` and exits successfully.
- Without `--force`, lists active sessions, terminals, and jobs, then refuses to stop and exits with an error.
- With `--force`, cancels active work, then waits for the runtime to exit and clean up. There is no time limit.

## `pst logs`

```sh
pst logs [--lines <count>] [--path]
```

- Prints the last `--lines` (or `-n`) lines of the log file. The default is `100`.
- `--path` prints the log file path without reading the file.
- If the log file does not exist, the command fails and prints the path it checked.

The runtime keeps up to five files of 10 MB each. `pst logs` reads backwards across `logs.jsonl` through `logs.4.jsonl`. After an upgrade, the first write splits oversized logs and retains recent complete entries.

## `pst diagnostics export`

```sh
pst diagnostics export [--out <path>]
```

Choose a new file or omit `--out` to save a timestamped ZIP in the current folder. The export works offline. It includes a summary of the last 1,000 log entries, startup error codes and source locations from `desktop-runtime.log`, platform, app and extension API versions, bundled database schema version and installed extensions with their versions and sources. A running local runtime supplies the source kinds for all registered installs. Offline, the export lists only extensions found in the home folder and marks linked directories. It omits free text, absolute paths and project content. Review the archive before sharing it.

## `pst login` and `pst logout`

`pst login` signs this device in to Prompt Studio Cloud. `pst logout` removes the device from your account and stops syncing its Cloud projects:

```sh
pst logout
```

It prints `Logged out. Local projects stay on this device.` If the account service cannot be reached, the device still logs out here but stays on the account's list. Remove it from another device with `pst devices remove`.

## `pst account billing`

```sh
pst account billing [show|subscribe|seats|manage|cancel|keep] [--seats <number>] [--confirm]
```

Manages your own Cloud subscription and prints JSON. The amounts, the currency and the tax rule come from the payment provider.

- `show` is the default. It prints the state, the lines with their amounts, the seats that are used and the next payment. Without a subscription, it prints what a new one costs. It prints `null` if the Cloud service has no payments, such as a self-hosted one.
- `subscribe` prints the address of the payment page. Open it in a browser to pay. `--seats` is the number of people you pay for. Without it, everyone in your teams gets a seat. After a failed payment, the page repairs that payment.
- `seats --seats <number>` prints what this number of seats costs now and with each next payment. Add `--confirm` to change it. More seats are charged to your payment method at once. If the answer has a `url`, open it to confirm the payment. Fewer seats are not refunded and cannot be fewer than the people who use one.
- `manage` prints the address of the page with the payment method and the invoices.
- `cancel` ends the subscription after the time that is already paid. `keep` takes that back.

## `pst cloud-deployment`

```sh
pst cloud-deployment [origin] [--reset] [--confirm]
```

Shows or changes which Prompt Studio Cloud deployment this device uses. Most people never need it. Use it when your organization runs its own deployment.

- Without options, it prints the current setting as JSON. `deploymentOrigin` is `null` when the device uses the default.
- `origin` selects a deployment by its HTTPS address, such as `https://studio.example.com`.
- `--reset` returns to the host's configured or default deployment. It cannot be combined with `origin`.
- `--confirm` agrees to sign out. Switching deployments while you are signed in requires it.

*Updated at: 2026-12-27*
