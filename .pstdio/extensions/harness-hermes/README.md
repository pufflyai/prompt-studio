# Supervisor with Hermes

Open **Project Planning → Supervisor** in Prompt Studio. Prompt Studio discovers the extension from `.pstdio/extensions/harness-hermes` after the repository’s normal `bun install`. Local mode uses a Hermes installation already present on the device running the Prompt Studio API. If you previously added the draft as a user extension, select the repository copy in Extensions. Its Activity threads, scheduled checks and new Hermes sessions use the instance you select. A session remembers its instance when you change the project selection. **Runs on** in the session composer overrides the project selection for that session.

| Instance | Project connection | Setup |
| --- | --- | --- |
| Local Hermes | **Local Hermes gateway** | Run Hermes Agent with its API server enabled. In project connection settings, enter its loopback URL, such as `http://127.0.0.1:8642`, and its API server key. Then select **Local Hermes**. |
| Remote Hermes | **Remote Hermes** | Enter the HTTPS URL and API server key for your Hermes gateway, then select **Remote Hermes**. |
| Prompt Studio Cloud | **Prompt Studio Cloud (PocketCoder)** | Enter the controller URL and a project-scoped key. Choose **Deploy cloud Hermes**, check **Cloud status**, and select **Prompt Studio Cloud** when the workspace is ready. |

Local means the device running the Prompt Studio API. Each gateway must answer authenticated requests to `GET /v1/models` and support the Hermes runs API. Give each project its own gateway or Hermes profile to isolate its native memory and tools. The host stores connection credentials. The automatically managed local profile exposes Slack controls in the extension. Explicitly connected local, remote and cloud gateways manage their own channels.

Without an explicit local connection, Supervisor looks for an existing local Hermes binary and uses its project profile. **Project Settings → Supervisor** shows the profile, model, selected instance, supervision settings, and Slack setup. Enable the API server in the host Hermes configuration. The binary lookup uses `PSTDIO_HERMES_BINARY`, then `$PSTDIO_HOME/tools/hermes/bin/hermes`, then `hermes` on PATH. The CLI fallback for session turns can detach from a running tool when interrupted. The gateway supports cancellation through the runs API.

## Slack setup

1. Open **Project Settings → Supervisor** with the local project profile selected. Run `pst pstdio.harness-hermes channels prepare` from the project to create a clean profile using the existing Hermes installation. Choose its provider and model with `hermes -p <local-profile> model`.
2. Copy the manifest under **Create the Slack app**, create an app from it at [Slack apps](https://api.slack.com/apps), and install it to your workspace. Create an app-level token with `connections:write`.
3. Run `hermes -p <local-profile> gateway setup` and select Slack. Enter the bot token and app-level token in Hermes. The tokens stay in the profile on the API host.
4. Return to **Supervisor** settings, enter the allowed member IDs and optional updates channel ID, then turn on **Connect Slack on save** and save. For a private channel, invite the app from Slack. You can DM the bot or mention it in a channel it belongs to.

For a remote Hermes gateway, configure Slack on that server. The bundled Prompt Studio Cloud template only connects to its configured model endpoint. See [Hermes Slack setup](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/slack).

If the earlier draft cloned a profile, review the profile’s memory, identity, skills and plugins before allowing Slack users to interact with it. To start with a clean profile, stop its gateway, move the original profile directory out of Hermes’s `profiles` directory and keep it as a backup, then run `channels prepare` and repeat Slack setup. Saving **Connect Slack on save** installs the current Activity mirror hook.

## Cloud deployment

The controller operator publishes an immutable `pstdio-hermes` template before projects can deploy instances. Build from the extension directory using a PocketCoder workspace image that provides the workload supervisor and its launcher:

```sh
docker build --build-arg POCKETCODER_WORKSPACE_IMAGE="$SUPERVISOR_IMAGE" -f cloud/Dockerfile -t "$HERMES_IMAGE" .
docker push "$HERMES_IMAGE"
docker run --rm --entrypoint cat "$HERMES_IMAGE" /opt/pocketcoder/workload.json
bun cloud/template.ts "$HERMES_IMAGE_DIGEST_REF" "$RUNTIME_DIGEST" "$VERSION" "$MODEL_URL" "$MODEL_NAME" "$CREDENTIAL_POLICY" > hermes-template.json
```

Use the published registry digest for the image and the descriptor's `runtime.digest` for the runtime. The model endpoint accepts OpenAI-compatible chat completions. A fixed-scope PocketCoder runtime issuer delivers the expiring model bearer. The service reads the current lease for every inference request. Register the manifest through the controller's template publication API. The operator configures restricted egress to the model endpoint.

Grant the project controller key access to `pstdio-hermes` with `templates:read`, `workspaces:create`, `workspaces:read`, `workspaces:cancel`, and `services:relay`. The template publisher and model issuer use separate credentials. Deploy uses the controller's active template by default. A repeated deploy reconnects to the project's live workspace. Project memory in Supervisor settings is shared across instances. Replies in existing Activity threads include their recent messages after redeployment. The template expires after 24 hours, or after eight idle hours. Stopping or expiring it discards the gateway's local files. Prompt Studio retains its Activity and session transcripts.

```sh
pst pstdio.harness-hermes cloud deploy
pst pstdio.harness-hermes cloud status
pst pstdio.harness-hermes instance connect --target cloud
pst pstdio.harness-hermes ask --conversation release --message "Which tickets are ready?"
pst pstdio.harness-hermes cloud stop
```

Use `--target local` or `--target server` to connect another instance. Enable scheduled supervision and set standing instructions in the extension settings. Supervisor defers automatic dispatch while Planner Auto Build is active. Planner supplies ticket context and checks readiness and capacity again when Supervisor requests a dispatch.

## Cloud workspace integration tests

Run `bun e2e/setup.ts` then `bun e2e/connections.ts` from this extension in an isolated Linux cloud workspace with Docker, Bun, OpenSSL and a published Prompt Studio CLI. Set `HERMES_E2E_PST` to the CLI executable. The integration launches Prompt Studio, two separate Hermes gateways, and a PocketCoder controller that deploys the built image. An OpenAI-compatible test model identifies the responding gateway and reports a nonce from its conversation history. The tests use temporary keys, a local certificate authority and a model issuer scoped to the test workspace.
