import { createAcpHarness, type HarnessProvider, l10n, type SessionMessage } from "@pstdio/sdk/extensions";
import { checkGeminiId, listGeminiSessions } from "./sessions";

// Gemini replays its private setup text as a user chunk before the first prompt.
export const stripWorkspaceContext = (messages: SessionMessage[]) => {
  const first = messages[0];
  const part = first?.parts[0];
  if (first?.role === "user" && part?.type === "text" && part.text.startsWith("<session_context>")) {
    const end = "</session_context>";
    const index = part.text.indexOf(end);
    if (index !== -1) part.text = part.text.slice(index + end.length).trimStart();
    if (!part.text) first.parts.shift();
    if (!first.parts.length) messages.shift();
  }
  return messages;
};

export const createGeminiHarness = () => {
  const acp = createAcpHarness(["gemini", "--acp"]);
  return {
    id: "gemini",
    label: l10n("harness.gemini", "Gemini CLI"),
    skills: { dir: ".gemini/skills" },
    capabilities: () => ["Approvals"],
    detect: async (ctx) => {
      try {
        const result = await ctx.process.run({ command: ["gemini", "--version"], timeoutMs: 5000 });
        if (result.exitCode === 0) return { available: true, version: result.stdout.trim() };
      } catch {}
      return { available: false, reason: "Install Gemini CLI and put gemini on PATH." };
    },
    ...acp,
    listSessions: (_ctx, input) => listGeminiSessions(input.cwd),
    resume: async (ctx, input) => {
      checkGeminiId(input.agentSessionId);
      return acp.resume(ctx, input);
    },
    getMessages: async (ctx, input) => {
      checkGeminiId(input.agentSessionId);
      return stripWorkspaceContext(await acp.getMessages(ctx, input));
    },
  } satisfies Omit<HarnessProvider, "ref">;
};
