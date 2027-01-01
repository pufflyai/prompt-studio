import { type HarnessParamValues, harnessParamValuesEqual } from "@pstdio/ui/param-editor";
import { useEffect, useState } from "react";
import { type HarnessPreset, useHarnessPresets } from "@/shared/agents/use-harness-presets";
import type { CommandParamFieldProps } from "@/workbench/public/react";
import { parseParamRecord, serializeParamRecord } from "./param-field-shared";
import { readRecentProfile, saveRecentHarnessSelection, saveRecentProfile } from "./recent-harness-param";

const readHarness = (value: CommandParamFieldProps["value"]) => {
  const record = parseParamRecord(value);
  const params =
    record.params && typeof record.params === "object" && !Array.isArray(record.params) ? record.params : {};
  return {
    instructions: record.instructions,
    harnessId: typeof record.harnessId === "string" ? record.harnessId : "",
    model: typeof record.model === "string" ? record.model : "",
    params: Object.fromEntries(
      Object.entries(params).filter(([, entry]) => typeof entry === "string" || typeof entry === "boolean"),
    ) as HarnessParamValues,
  };
};

const matchesSnapshot = (choice: ReturnType<typeof readHarness>, resolved?: string) => {
  if (!resolved) return false;
  const preset = readHarness(resolved);
  return (
    preset.harnessId === choice.harnessId &&
    preset.model === choice.model &&
    preset.instructions === choice.instructions &&
    harnessParamValuesEqual(preset.params, choice.params)
  );
};

const presetValue = (preset: HarnessPreset, config: CommandParamFieldProps["harness"]) => {
  if (config?.profileReferences) return serializeParamRecord({ profileId: preset.id });
  return serializeParamRecord({
    ...(config?.presentation === "chat" && { presetId: preset.id }),
    harnessId: preset.harnessId,
    model: preset.model,
    params: config?.settingsMode === "resolved" ? (preset.effectiveParams ?? preset.params) : preset.params,
    instructions: preset.instructions,
  });
};

const scopes = (projectId: string | undefined, { commandId, entry, harness, inline }: CommandParamFieldProps) => {
  const template = entry.metadata?.profileTemplate === true;
  const chat = harness?.presentation === "chat";
  const key = commandId ?? (chat ? "new-chat" : undefined);
  const scope = projectId && key ? JSON.stringify([projectId, key, entry.key]) : projectId;
  const remember =
    key && !inline && !template && !harness?.lockIdentity && !harness?.preserveSettings && !harness?.profileReferences;
  return { scope, formScope: remember ? scope : undefined, template, chat };
};

export const usePresetChoice = (projectId: string | undefined, props: CommandParamFieldProps) => {
  const { value, disabled, onChange, harness, onValidationChange } = props;
  const { lockIdentity, profileReferences, requires } = harness ?? {};
  const { scope, formScope, template, chat } = scopes(projectId, props);
  const choice = readHarness(value);
  const [formId, setFormId] = useState(() => (choice.harnessId ? undefined : readRecentProfile(formScope)));
  const raw = parseParamRecord(value);
  const snapshot = chat && Boolean(choice.harnessId);
  const localId = snapshot ? raw.presetId : formId;
  const id = profileReferences ? raw.profileId : localId;
  const profileId = typeof id === "string" ? id : undefined;
  const remember = (next?: string) => {
    setFormId(next);
    saveRecentProfile(formScope, next);
  };
  const { menu, selected, current, loading } = useHarnessPresets(template ? undefined : projectId, {
    profileId,
    requires,
    lockedHarness: lockIdentity ? choice.harnessId : undefined,
    onSelect: (preset) => {
      if (disabled) return;
      remember(preset.id);
      onChange(presetValue(preset, harness));
    },
  });
  const resolved = current ? presetValue(current, harness) : undefined;
  const restore = formScope && formId && !snapshot ? resolved : undefined;
  useEffect(() => {
    if (!formScope) return;
    const unavailable = loading ? "Loading profile…" : selected?.description;
    onValidationChange?.(formId && (!current || loading) ? unavailable : undefined);
    if (!disabled && !loading && restore && restore !== value) onChange(restore);
  }, [
    formScope,
    formId,
    current,
    selected?.description,
    loading,
    restore,
    value,
    onChange,
    disabled,
    onValidationChange,
  ]);
  const preserveSettings = Boolean(props.inline || harness?.preserveSettings);
  const chooseModel = (harnessId: string, model: string) => {
    if (disabled || (lockIdentity && choice.harnessId !== harnessId)) return;
    remember();
    if (!preserveSettings) saveRecentHarnessSelection(scope, { harnessId, model, params: {} });
    onChange(serializeParamRecord({ harnessId, model: model || undefined }));
  };
  // An existing chat draft is a snapshot. Only display the name while it describes the actual submission.
  const detached = snapshot && !profileReferences && !matchesSnapshot(choice, resolved);
  const active = detached ? undefined : current;
  return {
    menu: detached ? { ...menu, selectedPreset: undefined } : menu,
    selected: detached ? undefined : selected,
    preserveSettings,
    scope,
    chooseModel,
    harnessId: active?.harnessId ?? choice.harnessId,
    model: active ? (active.model ?? "") : choice.model,
    params: active ? (active.params ?? {}) : choice.params,
  };
};
