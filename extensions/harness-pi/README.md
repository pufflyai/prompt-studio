# Pi

Run the Pi coding agent from Prompt Studio. Install this optional extension to use Pi in the existing session and model controls.

## Install and sign in

Prompt Studio installs a private, pinned `@earendil-works/pi-coding-agent` CLI with this optional extension, using its Bun installer. An existing CLI on the runtime's PATH takes precedence. The private CLI runs with Prompt Studio's bundled Bun; no global Node installation or terminal setup is needed. Pi 0.79.0 or newer is required. Upgrade older global installations to `@earendil-works/pi-coding-agent` to receive Pi's security fixes.

Open a chat and choose **Sign in** in the session background, or use `/login`. Choose a provider and its browser or API-key method. Browser links, native provider choices, and masked code/key input stay in the chat. Complete browser sign-in and the session refreshes without restarting Prompt Studio. Use `/logout` to remove a stored account.

Pi owns credentials in its native agent directory, including when `PI_CODING_AGENT_DIR` changes it. Environment credentials and keys or commands in Pi's model configuration stay managed there. Readiness follows the selected model provider. Native extensions can register additional OAuth providers and selection prompts. Account actions run in a separate worker; cancelling or disabling the harness stops that worker and its callback listener without stopping other sessions. Replies stay outside conversation history and extension command events.

Install **Pi** from **Settings → Project → Extensions**, or run:

```sh
pst extensions add harness-pi
pst agents setup pstdio.harness-pi.harness.pi
```

The extension is optional and is not installed by default. Choose **Pi** in a new session's model menu, or start a session from the terminal:

```sh
pst sessions create --prompt "Review this project" \
  --agent pstdio.harness-pi.harness.pi
```

## Sessions

Pi runs in the session's workspace. Text, reasoning, tool results and token usage stream into the conversation. File attachments are passed to Pi with its native file input support. The Thinking option is hidden for models that do not support reasoning.

Continuing a conversation resumes the same native Pi session. History stays in Pi's own session store, including when `PI_CODING_AGENT_DIR` selects another agent directory. Stopping a turn or disabling the extension terminates its running Pi processes. A host restart cannot reconnect to a running process; saved conversations can be resumed.

Pi runs its configured tools with the access granted to the Pi process. This harness does not provide tool approval dialogs, interactive Pi extension dialogs, live steering, native slash commands beyond the host account commands, or session forking. Configure Pi itself for the tools and resources you want it to load.

Project skills are copied to `.pi/skills` before workspace sessions start. `pst agents setup` installs them into the current project too.

Pi loads project instructions, skills, settings, and native extensions only after you save a trust decision for that workspace in Pi. Run Pi interactively in the workspace and use `/trust`, then restart the Prompt Studio session. Account discovery uses the same saved decision before loading project providers.

See [Pi's documentation](https://github.com/earendil-works/pi/tree/main/packages/coding-agent) for provider setup, models, skills and tools.

## Account quotas

Run `pst harness-pi quotas` to inspect quota support. Pi's native API does not expose remaining account allowance, so this command returns `unsupported`. Use the connected provider's usage dashboard for its limits.

## Restricted reviews

Restricted model reviews require the host/SDK restricted-session contract and an explicit host launch configuration. They use the bundled Pi **0.79.0**, regardless of Pi on PATH. This adapter is qualified on macOS and Linux; other platforms refuse the capability.

Set these variables on the Prompt Studio runtime before starting it:

```sh
export PSTDIO_PI_RESTRICTED_ENABLED=1
export PSTDIO_PI_RESTRICTED_BASE_URL=http://127.0.0.1:8080/v1
export PSTDIO_PI_RESTRICTED_MODEL=local/review-model
```

The configured endpoint must implement OpenAI chat completions. Only HTTP to the literal loopback address `127.0.0.1` is qualified. Remote endpoints and HTTPS are unavailable until a scoped credential path is separately implemented and proven. URL credentials, queries, fragments and configuration substitutions are rejected. Only the exact configured `provider/model` and Thinking Off are accepted. Ordinary Pi authentication, model discovery and sessions are unchanged; their credentials are never borrowed for restricted inference.

The adapter authors one disposable `models.json` provider named `pstdio-restricted`. Its API-key field is the literal **`$PSTDIO_RESTRICTED_PROVIDER_KEY`** environment reference, never arbitrary Pi configuration or a shell command. The child binds it to the fixed inert protocol value `pstdio-restricted-loopback`; no host credential is read. The local provider must accept this inert value and must not require a reusable credential. No normal account file, model configuration, extension credential, proxy variable or inherited environment is copied. The inference request is limited to POST at the configured `/chat/completions` endpoint; redirects and other fetch paths fail closed.

Select and approve the displayed qualified review target through the consuming extension. It binds the configured model, safe displayed destination and opaque authority revision. Pi compares the frozen descriptor against fresh configuration again immediately before native launch. A changed endpoint or model requires a fresh selection; missing or changed authority fails before inference. No key is part of the target identity or saved selection.

Each restricted run uses its own private temporary HOME, agent directory and empty working directory outside the repository. RPC mode disables tools, native extensions, skills, prompt templates, themes, context-file discovery and native session persistence, with offline discovery. Supplied task bytes travel as one RPC text input. Unexpected tool calls and non-text output fail the run. The adapter enforces the host deadline/output ceiling, terminates the process group on cancellation and removes its temporary files. A parent-worker loss also terminates inference by a native watchdog; no restricted session can resume or fork into ordinary Pi.

The qualified-target host contract rejects an unselected or mismatched model/parameter before new admission and rechecks the target at queued launch. Pi also enforces that policy just before spawn, without falling back to ordinary Pi. Historical diagnostic receipts admitted by the earlier harness-wide G3 contract remain readable; a failed receipt cannot return successful review output. Successful receipt/output recovery stays host-owned and needs no native Pi session file.

Owned temporary roots live under one exact device/extension/project authority directory. Atomic root names record the owner process start identity and deadline. At most 100 entries are inspected, without traversing a shared temporary prefix. Dead/replaced or expired owners are removed; live requests are preserved. Symlinks, non-directory entries, foreign ownership and unproven identities refuse new restricted work. This also cleans roots left when a container restart kills native cleanup before its exit callback.

Qualification uses a synthetic loopback provider only, with attempted bash/write calls, redirects, inherited context/account markers, exact task text including a 128 KiB supplied source, bounded output, cancellation, deadlines and cleanup. No real account or model inference is required for these checks. Supporting SDK publication and a published dependency pin remain release requirements.

*Updated at: 2026-12-11*
