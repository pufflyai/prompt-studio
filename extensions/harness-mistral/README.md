# Mistral Vibe

Install and sign in to Mistral Vibe on the machine that runs Prompt Studio. The executable must be on PATH. Use the default CLI profile. Prompt Studio does not pass through `VIBE_HOME`.

```sh
pst extensions add harness-mistral
pst agents list
```

If the server starts with `MISTRAL_API_KEY` in its environment, you can grant the extension access from the project directory. Replace `SOURCE_IDENTITY` with the `sourceIdentity` from the first command.

```sh
pst extensions permissions show pstdio.harness-mistral
pst extensions permissions grant pstdio.harness-mistral --names MISTRAL_API_KEY --source-identity SOURCE_IDENTITY
```

Enable the extension in your project and select Mistral Vibe for a session. To bring in earlier conversations, open **Settings → Extensions → Mistral Vibe → Import sessions** and select the original local workspace. Use a full session ID if the conversation is missing from the list. Follow-ups affect the original conversation.

The harness starts `vibe-acp` through the Agent Client Protocol. It supports text, tool updates and one-time tool approval. Model selection and sign-in use the local CLI configuration.
