import {
  filterHarnessParamValues,
  HarnessParamEditor,
  type HarnessParamValues,
  ParamEditorRow,
} from "@pstdio/ui/param-editor";
import { findAgentModel } from "pstdio-api-contracts/agent-model-params";
import { useTranslation } from "react-i18next";
import { useHarnessParamPresentation } from "@/shared/agents/harness-param-presentation";
import { useAgentModels } from "@/shared/agents/use-agent-models";
import { useAgents } from "@/shared/agents/use-agents";
import { useHarnessParamDefaults, useUpdateHarnessParamDefaults } from "@/shared/agents/use-harness-param-defaults";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { useActionError } from "@/shared/components/use-action-error";
import { WorkspaceAgentMenu } from "@/shared/components/workspace-agent-menu";
import { useProjectDefaults, useUpdateProjectDefaults } from "../data/use-project-defaults";

interface ProjectDefaultsCardProps {
  projectId: string;
}

// The project's default harness and model, followed by the run options every session
// of that harness starts from. The options follow the selected model because a model
// can replace or drop harness params.
export const ProjectDefaultsCard = (props: ProjectDefaultsCardProps) => {
  const { projectId } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("settings");

  const { data: agents = [], isLoading: isAgentsLoading } = useAgents(projectId);
  const { data: project } = useProjectDefaults(projectId);
  const updateProjectDefaults = useUpdateProjectDefaults(projectId);

  const harnessOptions = agents.map((agent) => ({
    label: agent.name,
    value: agent.id,
    icon: agent.icon ? () => <ExtensionIcon name={agent.icon} size="xs" /> : undefined,
  }));
  const storedDefault = project?.default_agent_id ?? "";
  const selectedHarnessId = harnessOptions.some((option) => option.value === storedDefault) ? storedDefault : "";
  const selectedHarness = agents.find((agent) => agent.id === selectedHarnessId);

  const { data: models = [], isLoading: isModelsLoading } = useAgentModels(selectedHarnessId, {
    enabled: Boolean(selectedHarnessId),
    projectId,
  });
  const storedModelId = project?.default_agent_model ?? "";
  const selectedModelId = models.some((model) => model.id === storedModelId)
    ? storedModelId
    : (findAgentModel(models, undefined)?.id ?? "");
  const modelOptions = models.map((model) => ({
    label: model.label ?? model.id,
    value: model.id,
    description: model.description,
  }));

  const paramDefaults = useHarnessParamDefaults(projectId, selectedHarnessId || undefined);
  const updateParamDefaults = useUpdateHarnessParamDefaults(projectId, selectedHarnessId || undefined);
  const paramSchema = useHarnessParamPresentation(
    paramDefaults.data?.schema ?? selectedHarness?.params,
    findAgentModel(models, selectedModelId),
    selectedHarness?.extensionId,
    projectId,
  );
  const storedParamDefaults = paramDefaults.data?.defaults ?? {};
  const paramValues = filterHarnessParamValues(paramSchema, storedParamDefaults);

  const handleSelectHarness = (agentId: string) => {
    clearError();
    updateProjectDefaults.mutate(
      { default_agent_id: agentId, default_agent_model: null },
      {
        onError: (error) => {
          showError({
            title: t("agentRow.failedToSetDefaultHarness"),
            description: error.message,
          });
        },
      },
    );
  };

  const handleSelectModel = (modelId: string) => {
    if (!selectedHarnessId) return;
    clearError();
    updateProjectDefaults.mutate(
      { default_agent_id: selectedHarnessId, default_agent_model: modelId || null },
      {
        onError: (error) => {
          showError({
            title: t("agentRow.failedToSetDefaultModel"),
            description: error.message,
          });
        },
      },
    );
  };

  const handleParamsChange = (next: HarnessParamValues) => {
    clearError();
    // Params the selected model hides keep their stored value for the other models.
    updateParamDefaults.mutate(
      { ...storedParamDefaults, ...next },
      {
        onError: (error) => {
          showError({
            title: t("harnessesPanel.runDefaultsSaveError"),
            description: error.message,
          });
        },
      },
    );
  };

  return (
    <div
      data-testid="project-defaults-card"
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-lg)", position: "relative" }}
    >
      {errorNotice}
      <ParamEditorRow
        param={{
          id: "agent-model",
          name: "Default agent and model",
          type: "property",
          value: (
            <WorkspaceAgentMenu
              agentOptions={harnessOptions}
              selectedAgent={selectedHarnessId}
              onSelectAgent={handleSelectHarness}
              modelOptions={modelOptions}
              selectedModel={selectedModelId}
              onSelectModel={handleSelectModel}
              offersModels={selectedHarness?.supportsModels ?? true}
              isDisabled={updateProjectDefaults.isPending}
              isAgentsLoading={isAgentsLoading}
              isModelsLoading={isModelsLoading}
              labels={{
                agentSelect: t("agentRow.defaultHarnessSelect"),
                agentUnknown: t("agentRow.defaultHarnessNone"),
                agentLoading: t("agentRow.harnessLoading"),
                modelSelect: t("agentRow.defaultModelSelect"),
                modelNone: t("agentRow.defaultModelNone"),
                modelNoneAvailable: t("agentRow.modelNoneAvailable"),
                modelLoading: t("agentRow.modelLoading"),
                modelSearchPlaceholder: t("agentRow.modelSearch"),
              }}
            />
          ),
        }}
      />
      <div data-testid="project-run-defaults" style={{ opacity: paramDefaults.isLoading ? "0.5" : "1" }}>
        <HarnessParamEditor
          schema={Object.fromEntries(Object.entries(paramSchema ?? {}).filter(([key]) => key !== "collaboration_mode"))}
          overrides={paramValues}
          onOverridesChange={handleParamsChange}
          disabled={paramDefaults.isLoading || updateParamDefaults.isPending}
        />
      </div>
    </div>
  );
};
