# Mistral Vibe

Use [Mistral Vibe](https://github.com/mistralai/mistral-vibe) for local Prompt Studio conversations. The extension connects to `vibe-acp` over standard input and output. It was tested with Vibe 3.2.10.

1. Install Mistral Vibe and configure your model and credentials in Vibe. Run `vibe-acp --version` from the environment that starts Prompt Studio.
2. Install this extension and enable Mistral Vibe in the project.
3. Choose Mistral Vibe in Sessions or run the command below in a linked project.

```sh
pst sessions create --agent pstdio.harness-mistral.harness.mistral --prompt "Explain this project"
```

Vibe uses its configured model by default. Supply a Vibe model alias with `--model` to select another model. The extension uses Vibe's own permission settings. When Vibe requests approval, approving grants that request once. Choose Ask in Vibe if you want to review tool calls before they run.

Follow-ups load the original Vibe session in the same folder. On hosts with native import support, use the full Vibe session UUID in its original workspace.

```sh
pst sessions import-native --agent pstdio.harness-mistral.harness.mistral --agent-session-id <uuid>
```

The harness supports text conversations, reasoning, tool updates, approvals and cancellation. It requires a local workspace and does not provide a separate sign-in flow, attachment upload or remote execution.
