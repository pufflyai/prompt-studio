import type { AgentModel, HarnessParamDescriptor } from "@pstdio/sdk/extensions";
import { initializeClaude } from "./initialize";

const effortMetadata: Record<string, { label: string; icon: string }> = {
  low: { label: "Low", icon: "level-low" },
  medium: { label: "Medium", icon: "level-mid" },
  high: { label: "High", icon: "level-high" },
  xhigh: { label: "XHigh", icon: "level-xhigh" },
  max: { label: "Max", icon: "flame" },
};

const thinkingParam = (levels: string[]): HarnessParamDescriptor => ({
  type: "select",
  label: "Thinking",
  defaultValue: ["medium", "high"].find((level) => levels.includes(level)) ?? levels[0],
  options: levels.map((value) => ({
    label: effortMetadata[value]?.label ?? value,
    value,
    icon: effortMetadata[value]?.icon,
  })),
});

const asRecord = (value: unknown) =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;

const modelLabel = (label: string, resolved: unknown) => {
  const match = typeof resolved === "string" && /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(resolved);
  if (!match || match[1] !== label.toLowerCase()) return label;
  return `${label} ${match[2]}${match[3] ? `.${match[3]}` : ""}`;
};

export const parseClaudeModels = (input: unknown): AgentModel[] => {
  const models = asRecord(input)?.models;
  if (!Array.isArray(models)) return [];
  const seenIds = new Set<string>();

  const availableModels = models.flatMap((entry) => {
    const model = asRecord(entry);
    if (!model || typeof model.value !== "string") return [];
    const id = model.value;
    if (seenIds.has(id)) return [];
    seenIds.add(id);
    const levels = Array.isArray(model.supportedEffortLevels)
      ? model.supportedEffortLevels.filter((level): level is string => typeof level === "string")
      : [];
    const supportsEffort = model.supportsEffort === true && levels.length > 0;

    return [
      {
        id,
        ...(typeof model.displayName === "string" ? { label: modelLabel(model.displayName, model.resolvedModel) } : {}),
        ...(typeof model.description === "string" ? { description: model.description } : {}),
        paramOverrides: { thinking: supportsEffort ? thinkingParam(levels) : null },
      },
    ];
  });

  const namedModels = availableModels.filter(({ id }) => id !== "default");
  if (namedModels.length > 0) return namedModels;

  // Claude can be the only party allowed to select a model for the account.
  return availableModels.map(({ id, paramOverrides }) => ({ id, label: "Managed by Claude Code", paramOverrides }));
};

export const discoverClaudeModels = async () => parseClaudeModels(await initializeClaude());
