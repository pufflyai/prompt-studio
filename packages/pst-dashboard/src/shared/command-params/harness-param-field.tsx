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
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { WorkspaceAgentMenu } from "@/shared/components/workspace-agent-menu";
import { useProject } from "@/shared/projects/use-project";
import type { WorkbenchCore } from "@/workbench/public/index";
import { type CommandParamFieldProps, commandParamName } from "@/workbench/public/react";
import { changedHarnessParams } from "./harness-settings";
import { serializeParamRecord } from "./param-field-shared";
import {
  readRecentHarnessSelection,
  readRecentHarnessSetup,
  resolveInitialHarnessSelection,
  saveRecentHarnessSelection,
} from "./recent-harness-param";
import { usePresetChoice } from "./use-preset-choice";

interface HarnessParamFieldProps extends CommandParamFieldProps {
  workbench: WorkbenchCore;
}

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
  const { menu, selected, preserveSettings, harnessId, model, params, scope, chooseModel } = usePresetChoice(
    projectId,
    props,
  );
  // A stored selection can point at a harness whose extension is disabled; treat it as
  // unselected so the menu shows its empty state instead of fetching 404ing models.
  const selectedAgentInfo = agents.find((agent) => agent.id === harnessId);
  const isResolvedAgent = Boolean(selectedAgentInfo);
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

  const { agentOptions, modelOptions, label } = pickerOptions(
    agents,
    models,
    model,
    selectedAgentInfo?.name,
    entry.label,
  );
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

  useInitialChoice({
    agents,
    defaultAgent,
    disabled: Boolean(disabled || isAgentsLoading || lockIdentity || selected || preserveSettings),
    harnessId,
    model,
    onChange,
    scope,
  });
  useEffect(() => {
    // Saved overrides must survive until both harness and model schemas are known.
    if (
      disabled ||
      selected ||
      preserveSettings ||
      !isResolvedAgent ||
      !harnessParamDefaults.isSuccess ||
      !modelsQuery.isSuccess
    )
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
    selected,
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
    const saved = preserveSettings ? undefined : readRecentHarnessSetup(scope, agent);
    const next = {
      harnessId: agent,
      ...(saved?.model ? { model: saved.model } : {}),
      ...(saved?.params ? { params: saved.params } : {}),
    };
    if (!preserveSettings) saveRecentHarnessSelection(scope, { harnessId: agent });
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
    if (!preserveSettings) saveRecentHarnessSelection(scope, { harnessId, model: selected, params: selectedParams });
    onChange(serializeParamRecord(next));
  };
  const onChooseModel = selectManualModel(harnessId, Boolean(selected), handleSelectModel, chooseModel);
  const handleParamsChange = (overrides: HarnessParamValues) => {
    const nextParams = changedHarnessParams(overrides, effectiveParamDefaults, settingsMode);
    if (!preserveSettings) saveRecentHarnessSelection(scope, { harnessId, model, params: nextParams });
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
          onChooseModel={onChooseModel}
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
        {!selected && (
          <HarnessParamInlineControls
            schema={effectiveParamSchema ?? undefined}
            defaults={effectiveParamDefaults}
            overrides={effectiveParams}
            onOverridesChange={handleParamsChange}
            disabled={disabled || !isResolvedAgent}
            size="xs"
          />
        )}
      </HStack>
    );

  const picker = (
    <>
      <HarnessModelPicker
        {...menu}
        onChooseModel={onChooseModel}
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
      {!selected && (
        <HarnessParamEditor
          variant={props.harness?.presentation}
          showCommandParams={false}
          schema={effectiveParamSchema ?? undefined}
          defaults={effectiveParamDefaults}
          overrides={effectiveParams}
          onOverridesChange={handleParamsChange}
          disabled={disabled || !isResolvedAgent}
        />
      )}
    </>
  );

  if (!props.inline || menu.presets.length) return picker;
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
  agentName: string | undefined,
  fieldName: string,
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

  return {
    agentOptions,
    modelOptions,
    label: modelOptions.find((option) => option.value === model)?.label ?? agentName ?? fieldName,
  };
};

const useInitialChoice = (input: {
  agents: ReturnType<typeof useEligibleAgents>["agents"];
  defaultAgent?: string | null;
  disabled: boolean;
  harnessId: string;
  model: string;
  scope?: string;
  onChange: CommandParamFieldProps["onChange"];
}) => {
  const { agents, defaultAgent, disabled, harnessId, model, onChange, scope } = input;
  useEffect(() => {
    // Wait for the agent list so the first-available fallback resolves to a real harness
    // instead of committing an empty value before the options arrive.
    if (disabled) return;
    const next = resolveInitialHarnessSelection({
      current: { harnessId, model },
      recent: readRecentHarnessSelection(scope),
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
  }, [agents, defaultAgent, disabled, harnessId, model, onChange, scope]);
};

const selectManualModel =
  (
    current: string,
    hasPreset: boolean,
    update: (model: string) => void,
    replace: (agent: string, model: string) => void,
  ) =>
  (agent: string, model: string) => {
    if (!hasPreset && agent === current) update(model);
    else replace(agent, model);
  };
