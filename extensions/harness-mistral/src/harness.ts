import { createAcpHarness, type HarnessProvider, l10n } from "@pstdio/sdk/extensions";

const checkId = (id: string) => {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw new Error("Provide the full Vibe session UUID.");
};

export const createMistralHarness = (command = ["vibe-acp"]) => {
  const acp = createAcpHarness(command);
  return {
    id: "mistral",
    label: l10n("harness.mistral", "Mistral Vibe"),
    skills: { dir: ".vibe/skills" },
    capabilities: () => ["Approvals"],
    detect: async (ctx) => {
      try {
        const result = await ctx.process.run({ command: [...command, "--version"], timeoutMs: 5000 });
        if (result.exitCode === 0) return { available: true, version: result.stdout.trim() };
      } catch {}
      return { available: false, reason: "Install Mistral Vibe and put vibe-acp on PATH." };
    },
    ...acp,
    resume: (ctx, input) => {
      checkId(input.agentSessionId);
      return acp.resume(ctx, input);
    },
    getMessages: async (ctx, input) => {
      checkId(input.agentSessionId);
      const messages = await acp.getMessages(ctx, input);
      const first = messages.findIndex((message) => message.role === "user");
      return first < 0 ? [] : messages.slice(first);
    },
  } satisfies Omit<HarnessProvider, "ref">;
};
