/** @jsxImportSource @emotion/react */
import { ModelSelector, type SessionParameter, SessionParameters } from "@pstdio/ui-core/components";
import { Bot, type LucideIcon, Signal, SignalHigh, SignalLow, SignalMedium, Snail, Terminal, Zap } from "lucide-react";
import { useState } from "react";

const symbol = (Glyph: LucideIcon, color?: string) => <Glyph aria-hidden="true" css={{ color }} />;

const harnesses = [
  { value: "codex", label: "Codex", icon: symbol(Terminal, "var(--pstdio-tag-teal)") },
  { value: "claude", label: "Claude Code", icon: symbol(Bot, "var(--pstdio-tag-orange)") },
  { value: "open-code", label: "OpenCode", icon: symbol(Terminal), disabled: true },
];
const models = {
  codex: [
    { value: "gpt-6.2-sol", label: "GPT-6.2-Sol", description: "General-purpose coding model" },
    { value: "gpt-6.2-astra", label: "GPT-6.2-Astra", description: "For complex code and reasoning" },
    { value: "gpt-6.1-sol", label: "GPT-6.1-Sol" },
    { value: "gpt-6.1-terra", label: "GPT-6.1-Terra" },
    { value: "gpt-6-sol", label: "GPT-6-Sol" },
    { value: "gpt-6-luna", label: "GPT-6-Luna" },
  ],
  claude: [
    { value: "sonnet", label: "Sonnet" },
    { value: "opus", label: "Opus" },
    { value: "haiku", label: "Haiku" },
  ],
};
const effort: SessionParameter = {
  id: "effort",
  label: "Reasoning effort",
  type: "select",
  defaultValue: "medium",
  options: [
    { value: "low", label: "Low", icon: symbol(SignalLow, "var(--ui-muted-foreground)") },
    { value: "medium", label: "Medium", icon: symbol(SignalMedium, "var(--pstdio-tag-blue)") },
    { value: "high", label: "High", icon: symbol(SignalHigh, "var(--pstdio-tag-orange)") },
    { value: "xhigh", label: "XHigh", icon: symbol(Signal, "var(--pstdio-tag-red)") },
  ],
};
const speed: SessionParameter = {
  id: "speed",
  label: "Speed",
  type: "select",
  defaultValue: "standard",
  options: [
    { value: "standard", label: "Standard", icon: symbol(Snail, "var(--ui-muted-foreground)") },
    { value: "fast", label: "Fast", icon: symbol(Zap, "var(--pstdio-tag-yellow)") },
  ],
};

export interface SampleModelSettings {
  harness: keyof typeof models;
  model: string;
  overrides: Record<string, boolean | string>;
}

export const defaultModelSettings: SampleModelSettings = {
  harness: "codex",
  model: models.codex[0].value,
  overrides: {},
};

export const SampleModelControls = ({
  loading,
  disabled,
  value,
  onChange,
}: {
  loading?: boolean;
  disabled?: boolean;
  value?: SampleModelSettings;
  onChange?: (settings: SampleModelSettings) => void;
}) => {
  const [uncontrolled, setUncontrolled] = useState(defaultModelSettings);
  const { harness, model, overrides } = value ?? uncontrolled;
  const setSettings = onChange ?? setUncontrolled;

  return (
    <>
      <ModelSelector
        harnesses={harnesses}
        harness={harness}
        models={loading ? [] : models[harness]}
        model={model}
        loading={loading}
        disabled={disabled}
        onHarnessChange={(next) => {
          if (next !== "codex" && next !== "claude") return;
          setSettings({ harness: next, model: models[next][0].value, overrides: {} });
        }}
        onModelChange={(model) => setSettings({ harness, model, overrides })}
      />
      <SessionParameters
        parameters={harness === "codex" ? [effort, speed] : [effort]}
        overrides={overrides}
        onChange={(overrides) => setSettings({ harness, model, overrides })}
        disabled={disabled}
      />
    </>
  );
};
