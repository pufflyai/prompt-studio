# Gemini CLI

Install and sign in to Gemini CLI on the machine that runs Prompt Studio. The executable must be on PATH. If you use an API key, grant the extension access to `GEMINI_API_KEY` in the project’s process environment settings.

```sh
pst extensions add harness-gemini
pst agents list
```

Enable the extension in your project and select Gemini CLI for a session. To bring in earlier conversations, open **Settings → Extensions → Gemini CLI → Import sessions** and select the original local workspace. Use a full session ID if the conversation is missing from the list. Follow-ups affect the original conversation.

The harness starts `gemini --acp` through the Agent Client Protocol. It supports text, tool updates and one-time tool approval. Model selection and sign-in use the local CLI configuration.
