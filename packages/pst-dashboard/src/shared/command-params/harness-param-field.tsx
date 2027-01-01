import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScopedPopover as Popover, Portal } from "@pstdio/ui";
import {
  filterHarnessParamValues,
  HarnessModelPicker,
  HarnessParamEditor,
  HarnessParamInlineControls,
  type HarnessParamValues,
  harnessParamValuesEqual,
  ParamEditorLabel,
  resolveHarnessParamDefaults,
} from "@pstdio/ui/param-editor";
import { findAgentModel, resolveAgentModelParams } from "pst-api-contracts/agent-model-params";
import { type ReactNode, useEffect } from "react";
import { resolveSynchronizedModel } from "@/shared/agents/agent-model-selection";
import { useHarnessParamPresentation } from "@/shared/agents/harness-param-presentation";
import { useAgentModels } from "@/shared/agents/use-agent-models";
import { useAgents } from "@/shared/agents/use-agents";
import { useHarnessParamDefaults } from "@/shared/agents/use-harness-param-defaults";
import { useHarnessPresets } from "@/shared/agents/use-harness-presets";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { WorkspaceAgentMenu } from "@/shared/components/workspace-agent-menu";
import { useProject } from "@/shared/projects/use-project";
import type { WorkbenchCore } from "@/workbench/public/index";
import { type CommandParamFieldProps, commandParamName } from "@/workbench/public/react";
import { changedHarnessParams } from "./harness-settings";
import { parseParamRecord, serializeParamRecord } from "./param-field-shared";
import {
  readRecentHarnessSelection,
  readRecentHarnessSetup,
  resolveInitialHarnessSelection,
  saveRecentHarnessSelection,
} from "./recent-harness-param";

interface HarnessParamFieldProps extends CommandParamFieldProps {
  workbench: WorkbenchCore;
}

const readHarness = (value: CommandParamFieldProps["value"]) => {
  const record = parseParamRecord(value);
  const params =
    record.params && typeof record.params === "object" && !Array.isArray(record.params) ? record.params : {};
  return {
    harnessId: typeof record.harnessId === "string" ? record.harnessId : "",
    model: typeof record.model === "string" ? record.model : "",
    params: Object.fromEntries(
      Object.entries(params).filter(([, entry]) => typeof entry === "string" || typeof entry === "boolean"),
    ) as HarnessParamValues,
  };
};

const usePresetChoice = (projectId: string | undefined, props: HarnessParamFieldProps) => {
  const { value, disabled, onChange } = props;
  const { lockIdentity, settingsMode, profileReferences, requires } = props.harness ?? {};
  const rawId = profileReferences && parseParamRecord(value).profileId;
  const profileId = typeof rawId === "string" ? rawId : undefined;
  const preserveSettings = Boolean(profileId || props.inline || props.harness?.preserveSettings);
  const choice = readHarness(value);
  const { menu, selected, current } = useHarnessPresets(projectId, {
    profileId,
    requires,
    lockedHarness: lockIdentity ? choice.harnessId : undefined,
    onSelect: (preset) => {
      if (disabled) return;
      if (profileReferences) return onChange(serializeParamRecord({ profileId: preset.id }));
      const next = {
        harnessId: preset.harnessId,
        model: preset.model,
        params: settingsMode === "resolved" ? (preset.effectiveParams ?? preset.params) : preset.params,
      };
      if (!preserveSettings) saveRecentHarnessSelection(projectId, next);
      onChange(serializeParamRecord(next));
    },
  });
  return {
    menu,
    selected,
    preserveSettings,
    harnessId: current?.harnessId ?? choice.harnessId,
    model: current ? (current.model ?? "") : choice.model,
    params: current ? (current.params ?? {}) : choice.params,
  };
};

const useEligibleAgents = (projectId: string | undefined, requires?: "text-generation") => {
  const { data = [], isLoading } = useAgents(projectId);
  const agents = requires === "text-generation" ? data.filter((agent) => agent.supportsTextGeneration) : data;
  return { agents, isAgentsLoading: isLoading };
};

export const HarnessParamField = (props: HarnessParamFieldProps) => {
  const { entry, disabled, onChange, workbench } = props;
  const { lockIdentity, settingsMode } = props.harness ?? {};
  const projectId = getDashboardSelectedProjectId(workbench);
  const { data: project } = useProject(projectId);
  const { agents, isAgentsLoading } = useEligibleAgents(projectId, props.harness?.requires);
  const { menu, selected, preserveSettings, harnessId, model, params } = usePresetChoice(projectId, props);
  // A stored selection can point at a harness whose extension is disabled; treat it as
  // unselected so the menu shows its empty state instead of fetching 404ing models.
  const isResolvedAgent = agents.some((agent) => agent.id === harnessId);
  const selectedAgentInfo = agents.find((agent) => agent.id === harnessId);
  const harnessParamDefaults = useHarnessParamDefaults(
    projectId,
    isResolvedAgent ? harnessId : undefined,
    model || undefined,
  );
  const modelsQuery = useAgentModels(harnessId, {
    enabled: Boolean(harnessId) && isResolvedAgent,
    projectId,
  });
  const models = modelsQuery.data ?? [];

  const { agentOptions, modelOptions } = pickerOptions(agents, models, model);
  const defaultAgent = project?.default_agent_id;
  const baseParamSchema = harnessParamDefaults.data?.schema ?? selectedAgentInfo?.params;
  const selectedModelInfo = findAgentModel(models, model);
  const effectiveParamSchema = useHarnessParamPresentation(
    baseParamSchema,
    selectedModelInfo,
    selectedAgentInfo?.extensionId,
    projectId,
  );
  const effectiveParamDefaults = resolveHarnessParamDefaults(effectiveParamSchema, harnessParamDefaults.data?.defaults);
  const effectiveParams = filterHarnessParamValues(effectiveParamSchema, params);

  useEffect(() => {
    // Wait for the agent list so the first-available fallback resolves to a real harness
    // instead of committing an empty value before the options arrive.
    if (disabled || isAgentsLoading || lockIdentity || preserveSettings) return;
    const next = resolveInitialHarnessSelection({
      current: { harnessId, model },
      recent: readRecentHarnessSelection(projectId),
      defaultAgent,
      agents,
    });
    if (next.harnessId === harnessId && next.model === model) return;
    onChange(
      serializeParamRecord({
        harnessId: next.harnessId,
        ...(next.model ? { model: next.model } : {}),
        ...(next.params ? { params: next.params } : {}),
      }),
    );
  }, [
    agents,
    defaultAgent,
    disabled,
    harnessId,
    isAgentsLoading,
    model,
    onChange,
    projectId,
    lockIdentity,
    preserveSettings,
  ]);

  useEffect(() => {
    // Saved overrides must survive until both harness and model schemas are known.
    if (disabled || preserveSettings || !isResolvedAgent || !harnessParamDefaults.isSuccess || !modelsQuery.isSuccess)
      return;
    // A remembered model can be stale for the selected harness; swap it for an
    // offered one (or clear it) once the model list is known.
    const next = resolveSynchronizedModel({
      currentAgent: harnessId,
      currentModel: model,
      modelsQuery,
      modelHistory: [],
    });
    const synchronizedModel = next === undefined ? model : next;
    const synchronizedModelInfo = findAgentModel(models, synchronizedModel);
    const synchronizedSchema = resolveAgentModelParams(baseParamSchema, synchronizedModelInfo);
    const synchronizedParams = filterHarnessParamValues(synchronizedSchema, params);
    if ((next === undefined || next === model) && harnessParamValuesEqual(params, synchronizedParams)) return;
    onChange(
      serializeParamRecord({
        harnessId,
        ...(synchronizedModel ? { model: synchronizedModel } : {}),
        ...(Object.keys(synchronizedParams).length ? { params: synchronizedParams } : {}),
      }),
    );
  }, [
    baseParamSchema,
    preserveSettings,
    disabled,
    harnessId,
    harnessParamDefaults.isSuccess,
    isResolvedAgent,
    model,
    models,
    modelsQuery,
    onChange,
    params,
  ]);

  const handleSelectAgent = (agent: string) => {
    if (lockIdentity) return;
    const saved = preserveSettings ? undefined : readRecentHarnessSetup(projectId, agent);
    const next = {
      harnessId: agent,
      ...(saved?.model ? { model: saved.model } : {}),
      ...(saved?.params ? { params: saved.params } : {}),
    };
    if (!preserveSettings) saveRecentHarnessSelection(projectId, { harnessId: agent });
    onChange(serializeParamRecord(next));
  };
  const handleSelectModel = (selected: string) => {
    const selectedInfo = findAgentModel(models, selected);
    const selectedParams = filterHarnessParamValues(resolveAgentModelParams(baseParamSchema, selectedInfo), params);
    const next = {
      harnessId,
      ...(selected ? { model: selected } : {}),
      ...(Object.keys(selectedParams).length ? { params: selectedParams } : {}),
    };
    if (!preserveSettings)
      saveRecentHarnessSelection(projectId, { harnessId, model: selected, params: selectedParams });
    onChange(serializeParamRecord(next));
  };
  const handleParamsChange = (overrides: HarnessParamValues) => {
    const nextParams = changedHarnessParams(overrides, effectiveParamDefaults, settingsMode);
    if (!preserveSettings) saveRecentHarnessSelection(projectId, { harnessId, model, params: nextParams });
    onChange(
      serializeParamRecord({
        harnessId,
        ...(model ? { model } : {}),
        ...(Object.keys(nextParams).length ? { params: nextParams } : {}),
      }),
    );
  };

  if (props.harness?.presentation === "chat")
    return (
      <HStack gap="2xs" minW="0">
        <WorkspaceAgentMenu
          {...menu}
          agentOptions={agentOptions}
          selectedAgent={isResolvedAgent ? harnessId : ""}
          onSelectAgent={handleSelectAgent}
          modelOptions={modelOptions}
          selectedModel={model}
          onSelectModel={handleSelectModel}
          offersModels={selectedAgentInfo?.supportsModels}
          isDisabled={disabled}
          isAgentSwitchDisabled={lockIdentity}
          isAgentsLoading={isAgentsLoading}
          isModelsLoading={modelsQuery.isLoading}
          size="xs"
        />
        <HarnessParamInlineControls
          schema={effectiveParamSchema ?? undefined}
          defaults={effectiveParamDefaults}
          overrides={effectiveParams}
          onOverridesChange={handleParamsChange}
          disabled={disabled || !isResolvedAgent}
          size="xs"
        />
      </HStack>
    );

  const picker = (
    <>
      <HarnessModelPicker
        {...menu}
        variant={props.harness?.presentation}
        label={commandParamName(entry)}
        description={selected?.disabled ? selected.description : entry.description}
        harnesses={agents.map((agent) => ({
          id: agent.id,
          name: agent.name,
          disabled: agent.availability.type === "NOT_FOUND",
          icon: agent.icon,
        }))}
        models={modelOptions.map((option) => ({
          id: option.value,
          name: option.label,
          description: option.description,
        }))}
        harnessId={isResolvedAgent ? harnessId : ""}
        model={model}
        disabled={disabled}
        lockHarness={lockIdentity}
        loadingHarnesses={isAgentsLoading}
        loadingModels={modelsQuery.isLoading}
        onHarnessChange={handleSelectAgent}
        onModelChange={handleSelectModel}
      />
      <HarnessParamEditor
        variant={props.harness?.presentation}
        showCommandParams={false}
        schema={effectiveParamSchema ?? undefined}
        defaults={effectiveParamDefaults}
        overrides={effectiveParams}
        onOverridesChange={handleParamsChange}
        disabled={disabled || !isResolvedAgent}
      />
    </>
  );

  if (!props.inline) return picker;
  const label =
    selected?.name ||
    modelOptions.find((option) => option.value === model)?.label ||
    selectedAgentInfo?.name ||
    entry.label;
  return (
    <InlineHarnessPicker entry={entry} label={label} disabled={disabled}>
      {picker}
    </InlineHarnessPicker>
  );
};

const InlineHarnessPicker = ({
  entry,
  label,
  disabled,
  children,
}: Pick<HarnessParamFieldProps, "entry" | "disabled"> & { label: string; children: ReactNode }) => {
  return (
    <Stack gap="xs" minW="0">
      <ParamEditorLabel name={entry.label} description={entry.description} />
      <Popover.Root positioning={{ placement: "bottom-end", strategy: "fixed" }}>
        <Popover.Trigger asChild>
          <Button size="xs" variant="outline" aria-label={`${entry.label} ${label}`} disabled={disabled}>
            <Text as="span" truncate>
              {label}
            </Text>
          </Button>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content p="sm" w="sm" maxW="90vw">
              {children}
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
    </Stack>
  );
};

const pickerOptions = (
  agents: NonNullable<ReturnType<typeof useAgents>["data"]>,
  models: NonNullable<ReturnType<typeof useAgentModels>["data"]>,
  model: string,
) => {
  const agentOptions = agents.map((agent) => ({
    label: agent.name,
    value: agent.id,
    disabled: agent.availability.type === "NOT_FOUND",
    description: agent.availability.reason,
    icon: agent.icon ? () => <ExtensionIcon name={agent.icon} size="xs" /> : undefined,
  }));
  const modelOptions = models.map((entry) => ({
    label: entry.label ?? entry.id,
    value: entry.id,
    description: entry.description,
  }));
  if (model && !modelOptions.some((option) => option.value === model)) {
    modelOptions.push({ label: model, value: model, description: undefined });
  }

  return { agentOptions, modelOptions };
};
