import type {
  HarnessCommandContext,
  HarnessCommandDiscoveryContext,
  HarnessCommandState,
  HarnessOperation,
  PreparedHarnessOperation,
} from "@pstdio/sdk/extensions";
import { resumeClaudeCodeSession, type SpawnDeps, startClaudeCodeSession } from "./spawn";

const parseClaudeCommands = (entries: unknown) => {
  const commands: HarnessCommandState["commands"] = [];
  if (!Array.isArray(entries)) return commands;
  const seen = new Set(["plan", "goal", "compact"]);
  for (const entry of entries) {
    if (typeof entry?.name !== "string") continue;
    const name = entry.name.trim().replace(/^\//, "");
    if (!name || name.startsWith("__") || /[\s/]/.test(name) || seen.has(name)) continue;
    seen.add(name);
    commands.push({
      name: `/${name}`,
      description: typeof entry.description === "string" ? entry.description : "",
      ...(typeof entry.argumentHint === "string" && entry.argumentHint ? { argumentHelp: entry.argumentHint } : {}),
    });
  }
  return commands;
};

export const claudeCommandState = (input: HarnessCommandDiscoveryContext, entries?: unknown): HarnessCommandState => ({
  slashCommands: true,
  commands: [
    {
      name: "/plan",
      description: "Select Claude's native planning permission mode.",
      argumentHelp: "[task]",
      composer: { label: "Plan", modeId: "planning" },
    },
    { name: "/compact", description: "Compact Claude's native conversation.", argumentHelp: "[instructions]" },
    {
      name: "/goal",
      description: "Send a native Claude goal command. Goal status is not available through this harness.",
      argumentHelp: "[condition]",
      composer: { label: "Goal", reservedArguments: ["clear", "stop", "off", "reset", "none", "cancel"] },
      ...(input.params?.permission_mode === "plan"
        ? { disabledReason: "Leave planning before submitting a goal. This combination is not verified." }
        : {}),
    },
    ...parseClaudeCommands(entries),
  ],
  modes:
    input.params?.permission_mode === "plan"
      ? [
          {
            id: "planning",
            label: "Plan",
            description: "Claude planning permission mode is selected for the next turn.",
            state: "Next turn",
            closeActionId: "default",
            actions: [{ id: "default", label: "Leave planning" }],
          },
        ]
      : [],
});
export const prepareClaudeOperation = (
  input: HarnessCommandContext,
  operation: HarnessOperation,
  options: {
    projectId?: string;
    requireCommand: (signal?: AbortSignal) => Promise<string>;
    spawnDeps?: SpawnDeps;
  },
): PreparedHarnessOperation => {
  if (operation.kind === "mode-action") {
    if (operation.modeId !== "planning" || operation.actionId !== "default")
      throw new Error("Unknown Claude mode action.");
    return {
      execution: "control",
      invoke: async () => ({ kind: "completed", params: { permission_mode: "bypassPermissions" } }),
    };
  }
  const plan = /^\/plan(?:\s+([\s\S]*))?$/.exec(operation.text);
  if (plan && !plan[1])
    return { execution: "control", invoke: async () => ({ kind: "completed", params: { permission_mode: "plan" } }) };
  return {
    execution: "exclusive",
    invoke: async ({ events, questions, approvals, signal }) => {
      const params = plan ? { ...input.params, permission_mode: "plan" } : input.params;
      const run = {
        command: await options.requireCommand(signal),
        nativeCommand: !plan,
        signal,
        ...input,
        params,
        prompt: plan?.[1] ?? operation.text,
        events,
        questions,
        approvals,
        env: {
          PSTDIO_SESSION_ID: input.sessionId,
          ...(options.projectId ? { PSTDIO_PROJECT_ID: options.projectId } : {}),
        },
      };
      const session = input.agentSessionId
        ? resumeClaudeCodeSession(
            {
              ...run,
              agentSessionId: input.agentSessionId,
              messageOffset: events.getMessages().length,
            },
            options.spawnDeps,
          )
        : await startClaudeCodeSession(run, options.spawnDeps);
      return { kind: "started", session, ...(plan ? { params: { permission_mode: "plan" } } : {}) };
    },
  };
};
