import { describe, expect, test } from "bun:test";
import { parseClaudeModels } from "./models";
import { buildResumeArgs, buildStartSessionArgs } from "./spawn";

describe("parseClaudeModels", () => {
  test("lists named models in CLI order and deduplicates exact IDs", () => {
    const models = parseClaudeModels({
      models: [
        { value: "default", displayName: "Default (recommended)", description: "Sonnet 5.5 · Best for everyday tasks" },
        { value: "sonnet", displayName: "Sonnet 5.5" },
        { value: "opus", displayName: "Opus 5.5", description: "For complex work and everyday tasks" },
        { value: "opus", displayName: "Repeated Opus entry" },
        { value: "haiku", displayName: "Haiku 4.5" },
      ],
    });

    expect(models.map(({ id, label }) => ({ id, label }))).toEqual([
      { id: "sonnet", label: "Sonnet 5.5" },
      { id: "opus", label: "Opus 5.5" },
      { id: "haiku", label: "Haiku 4.5" },
    ]);
  });

  test("lets Claude choose when its catalog offers no named models", () => {
    const models = parseClaudeModels({
      models: [{ value: "default", displayName: "Default (recommended)", description: "Use the default model" }],
    });

    expect(models).toEqual([{ id: "default", label: "Managed by Claude Code", paramOverrides: { thinking: null } }]);
  });

  test("removes thinking for unsupported models and preserves per-model effort levels", () => {
    expect(
      parseClaudeModels({
        models: [
          {
            value: "opus[1m]",
            displayName: "Opus (1M context)",
            description: "Opus 4.7 with 1M context",
            supportsEffort: true,
            supportedEffortLevels: ["low", "medium", "high", "xhigh"],
          },
          {
            value: "sonnet",
            displayName: "Sonnet",
            description: "Balanced",
            supportsEffort: true,
            supportedEffortLevels: ["low", "medium", "high"],
          },
          { value: "haiku", displayName: "Haiku", supportsEffort: false },
          {
            value: "claude-fable-5[1m]",
            displayName: "claude-fable-5[1m]",
            description: "Custom model",
            supportsEffort: true,
            supportedEffortLevels: ["low", "high"],
          },
        ],
      }),
    ).toEqual([
      {
        id: "opus[1m]",
        label: "Opus (1M context)",
        description: "Opus 4.7 with 1M context",
        paramOverrides: {
          thinking: {
            type: "select",
            label: "Thinking",
            defaultValue: "medium",
            options: [
              { label: "Low", value: "low", icon: "level-low" },
              { label: "Medium", value: "medium", icon: "level-mid" },
              { label: "High", value: "high", icon: "level-high" },
              { label: "XHigh", value: "xhigh", icon: "level-xhigh" },
            ],
          },
        },
      },
      {
        id: "sonnet",
        label: "Sonnet",
        description: "Balanced",
        paramOverrides: {
          thinking: {
            type: "select",
            label: "Thinking",
            defaultValue: "medium",
            options: [
              { label: "Low", value: "low", icon: "level-low" },
              { label: "Medium", value: "medium", icon: "level-mid" },
              { label: "High", value: "high", icon: "level-high" },
            ],
          },
        },
      },
      { id: "haiku", label: "Haiku", paramOverrides: { thinking: null } },
      {
        id: "claude-fable-5[1m]",
        label: "claude-fable-5[1m]",
        description: "Custom model",
        paramOverrides: {
          thinking: {
            type: "select",
            label: "Thinking",
            defaultValue: "high",
            options: [
              { label: "Low", value: "low", icon: "level-low" },
              { label: "High", value: "high", icon: "level-high" },
            ],
          },
        },
      },
    ]);
  });
});

test("shows the CLI's Opus version and keeps the selected alias and effort on start and resume", () => {
  const [opus] = parseClaudeModels({
    models: [
      {
        value: "opus",
        displayName: "Opus",
        resolvedModel: "claude-opus-5-6",
        description: "Opus 5.6 · For complex work and everyday tasks",
        supportsEffort: true,
        supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"],
      },
    ],
  });
  expect(opus).toMatchObject({ id: "opus", label: "Opus 5.6" });
  const thinking = opus!.paramOverrides?.thinking;
  if (thinking?.type !== "select") throw new Error("Missing effort choices");
  expect(thinking.options.map((option) => option.value)).toContain("max");
  const input = { model: opus!.id, params: { thinking: "max" as const } };
  for (const args of [buildStartSessionArgs(input), buildResumeArgs({ ...input, agentSessionId: "session" })]) {
    expect(args[args.indexOf("--model") + 1]).toBe("opus");
    expect(args[args.indexOf("--effort") + 1]).toBe("max");
  }
});
