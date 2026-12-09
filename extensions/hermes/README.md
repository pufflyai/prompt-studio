# Hermes

Install this extension in Prompt Studio to run Hermes Agent on your device. It uses Hermes for model setup, credentials, conversation history, and tools.

## Install on another device

1. Find **Hermes** in Prompt Studio's **Extensions** catalog and install it, or install a Hermes package file with `pst extensions add ./pstdio.hermes-0.1.0.tgz`.
2. Open a local project and choose **Hermes** for a session. The first turn reuses a supported Hermes Agent installation or installs the official Hermes Agent v1.0.0 release. To prepare it before starting a session, run **Set up Hermes** from the command palette.
3. If Hermes asks for a model, run **Configure Hermes model** from the command palette and choose your provider and model in the Hermes terminal wizard. Hermes stores the credentials on this device.
4. Send a message, then send another in the same session to continue the conversation.

The setup command is also available as `pst pstdio.hermes setup` from a linked project. If it reports that a model needs configuration, run `hermes setup model` in your terminal. Use a provider you already have access to. With a local inference server, Hermes's model wizard accepts a custom endpoint.

Hermes uses its standard installation path. Prompt Studio calls the installer only when it cannot find Hermes, and leaves an existing installation and its model settings in place. The command-line installer skips optional browser, desktop, and computer-use components. Hermes Agent provides separate setup documentation for macOS, Linux, and Windows. [Official installation guide](https://hermesagent.com/docs/getting-started/installation)

Local sessions use Hermes's built-in ACP interface. The setup command checks that your installation supports it. [Hermes ACP guide](https://hermesagent.com/docs/user-guide/features/acp)

## Connect an existing gateway

Open **Extensions → Hermes → Settings → Connections** and set the gateway origin and private API key. Use a Hermes Agent gateway with the native Runs API. **Set up Hermes** checks this connection when configured. [Hermes API server](https://hermesagent.com/docs/user-guide/features/api-server)

From a Prompt Studio checkout, create an installable package with `pst extensions pack extensions/hermes --out-dir /path/to/output`.
