import { Box, Button, Dialog, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Cpu, TerminalIcon } from "lucide-react";
import { useState } from "react";
import * as SessionResourceActionsExamples from "../../modules/sessions/session-resource-actions.examples";
import { frame, variants } from "../../workbench/canvases/example-frame";
import { WorkspaceAgentMenu, type WorkspacePanelMenuOption } from "./workspace-agent-menu";

const meta: CanvasMeta<typeof WorkspaceAgentMenu> = {
  component: WorkspaceAgentMenu,
  decorators: [
    (Story) => (
      <Box maxWidth="400px">
        <Story />
      </Box>
    ),
  ],
};

type Story = CanvasFrame<typeof WorkspaceAgentMenu>;
const agentOptions = [
  { label: "Claude Code", value: "claude-code", icon: TerminalIcon },
  { label: "OpenCode", value: "opencode", icon: TerminalIcon },
  { label: "Codex", value: "codex", icon: Cpu },
];
const modelsByAgent: Record<string, WorkspacePanelMenuOption[]> = {
  "claude-code": [
    { label: "Claude Sonnet 4", value: "claude-sonnet-4", description: "Balanced speed and intelligence" },
    { label: "Claude Opus 4", value: "claude-opus-4" },
    { label: "Claude Haiku 4", value: "claude-haiku-4" },
  ],
  opencode: [
    { label: "openai/gpt-5.5", value: "openai/gpt-5.5" },
    { label: "opencode/gpt-5.5", value: "opencode/gpt-5.5" },
    { label: "google/gemini-2.5-pro", value: "google/gemini-2.5-pro" },
  ],
  codex: [
    { label: "GPT-4o", value: "gpt-4o" },
    { label: "o3", value: "o3" },
  ],
};
const defaultModelByAgent: Record<string, string> = {
  "claude-code": "claude-sonnet-4",
  opencode: "openai/gpt-5.5",
  codex: "o3",
};
// A long provider list: the selected model is not first in the harness response.
const longModelList: WorkspacePanelMenuOption[] = [
  { label: "anthropic/claude-sonnet-4", value: "anthropic/claude-sonnet-4" },
  { label: "anthropic/claude-opus-4", value: "anthropic/claude-opus-4" },
  { label: "openai/gpt-5.5", value: "openai/gpt-5.5" },
  { label: "openai/gpt-5.5-mini", value: "openai/gpt-5.5-mini" },
  { label: "google/gemini-2.5-pro", value: "google/gemini-2.5-pro" },
  { label: "google/gemini-2.5-flash", value: "google/gemini-2.5-flash" },
  { label: "xai/grok-4", value: "xai/grok-4" },
  { label: "deepseek/deepseek-v3.2", value: "deepseek/deepseek-v3.2" },
  { label: "meta/llama-4-maverick", value: "meta/llama-4-maverick" },
  { label: "mistral/mistral-large", value: "mistral/mistral-large" },
];
const DefaultState: Story = {
  id: "shared-workspaceagentmenu--default",
  render: () => {
    const [selectedAgent, setSelectedAgent] = useState("claude-code");
    const [selectedModel, setSelectedModel] = useState("claude-sonnet-4");
    const [selectedPreset, setPreset] = useState<string | undefined>("quick");
    const [browse, setBrowse] = useState("");
    const handleSelectAgent = (agent: string) => {
      setSelectedAgent(agent);
      setSelectedModel(defaultModelByAgent[agent] ?? "");
    };
    return (
      <WorkspaceAgentMenu
        agentOptions={agentOptions}
        selectedAgent={selectedAgent}
        presets={[
          { id: "quick", name: "Light", icon: "zap", color: "orange", description: "Codex · o3" },
          { id: "offline", name: "Deep review", description: "Harness unavailable", disabled: true },
        ]}
        selectedPreset={selectedPreset}
        onBrowseHarness={setBrowse}
        browsedModels={modelsByAgent[browse]}
        onChooseModel={(agent, model) => {
          setPreset(undefined);
          setSelectedAgent(agent);
          setSelectedModel(model);
        }}
        onPresetChange={(id) => {
          setPreset(id);
          setSelectedAgent("codex");
          setSelectedModel("o3");
        }}
        onSelectAgent={handleSelectAgent}
        modelOptions={modelsByAgent[selectedAgent] ?? []}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
      />
    );
  },
};
const SingleAgent: Story = {
  id: "shared-workspaceagentmenu--single-agent",
  render: () => {
    const [selectedModel, setSelectedModel] = useState("claude-sonnet-4");
    return (
      <WorkspaceAgentMenu
        agentOptions={[agentOptions[0]]}
        selectedAgent="claude-code"
        onSelectAgent={() => undefined}
        modelOptions={modelsByAgent["claude-code"]}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
      />
    );
  },
};
const LongModelList: Story = {
  id: "shared-workspaceagentmenu--long-model-list",
  render: () => {
    const [selectedModel, setSelectedModel] = useState("google/gemini-2.5-flash");
    return (
      <WorkspaceAgentMenu
        agentOptions={[agentOptions[1]]}
        selectedAgent="opencode"
        onSelectAgent={() => undefined}
        modelOptions={longModelList}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
      />
    );
  },
};
const NoModels: Story = {
  id: "shared-workspaceagentmenu--no-models",
  render: () => {
    const [selectedAgent, setSelectedAgent] = useState("claude-code");
    return (
      <WorkspaceAgentMenu
        agentOptions={agentOptions}
        selectedAgent={selectedAgent}
        onSelectAgent={setSelectedAgent}
        modelOptions={[]}
        selectedModel=""
        onSelectModel={() => undefined}
      />
    );
  },
};
// A harness without models, such as a remote machine whose template picks the model.
const WithoutModelChoice: Story = {
  id: "shared-workspaceagentmenu--without-model-choice",
  render: () => {
    const [selectedAgent, setSelectedAgent] = useState("claude-code");
    return (
      <WorkspaceAgentMenu
        agentOptions={[...agentOptions, { label: "Outdated Agent", value: "unavailable", icon: Cpu, disabled: true }]}
        selectedAgent={selectedAgent}
        onSelectAgent={setSelectedAgent}
        modelOptions={[]}
        selectedModel=""
        onSelectModel={() => undefined}
        offersModels={false}
      />
    );
  },
};
// A session's harness is fixed and offers no models, so there is nothing to choose.
const WithoutModelChoiceLockedAgent: Story = {
  id: "shared-workspaceagentmenu--without-model-choice-locked-agent",
  args: {
    agentOptions,
    selectedAgent: "claude-code",
    onSelectAgent: () => undefined,
    modelOptions: [],
    selectedModel: "",
    onSelectModel: () => undefined,
    offersModels: false,
    isAgentSwitchDisabled: true,
  },
};
const DisabledState: Story = {
  id: "shared-workspaceagentmenu--disabled",
  args: {
    agentOptions,
    selectedAgent: "claude-code",
    onSelectAgent: () => undefined,
    modelOptions: modelsByAgent["claude-code"],
    selectedModel: "claude-sonnet-4",
    onSelectModel: () => undefined,
    isDisabled: true,
  },
};
const DisabledAgentSwitch: Story = {
  id: "shared-workspaceagentmenu--disabled-agent-switch",
  render: () => {
    const [selectedModel, setSelectedModel] = useState("claude-sonnet-4");
    return (
      <WorkspaceAgentMenu
        agentOptions={agentOptions}
        selectedAgent="claude-code"
        onSelectAgent={() => undefined}
        modelOptions={modelsByAgent["claude-code"]}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
        isAgentSwitchDisabled
      />
    );
  },
};
const unavailableReason = "Requires Codex 0.157.0 or newer. Found 0.155.0.";
const WithDisabledAgent: Story = {
  id: "shared-workspaceagentmenu--with-disabled-agent",
  render: () => {
    const [selectedAgent, setSelectedAgent] = useState("claude-code");
    const [selectedModel, setSelectedModel] = useState("claude-sonnet-4");
    const allAgents = [
      ...agentOptions,
      {
        label: "Outdated Agent",
        value: "unavailable",
        icon: Cpu,
        disabled: true,
        description: unavailableReason,
      },
    ];
    const handleSelectAgent = (agent: string) => {
      setSelectedAgent(agent);
      setSelectedModel(defaultModelByAgent[agent] ?? "");
    };
    return (
      <WorkspaceAgentMenu
        agentOptions={allAgents}
        selectedAgent={selectedAgent}
        onSelectAgent={handleSelectAgent}
        modelOptions={modelsByAgent[selectedAgent] ?? []}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
      />
    );
  },
};
const Loading: Story = {
  id: "shared-workspaceagentmenu--loading",
  args: {
    agentOptions: [],
    selectedAgent: "",
    onSelectAgent: () => undefined,
    modelOptions: [],
    selectedModel: "",
    onSelectModel: () => undefined,
    isAgentsLoading: true,
    isModelsLoading: true,
  },
};
const NoSelection: Story = {
  id: "shared-workspaceagentmenu--no-selection",
  render: () => {
    const [selectedAgent, setSelectedAgent] = useState("");
    const [selectedModel, setSelectedModel] = useState("");
    const handleSelectAgent = (agent: string) => {
      setSelectedAgent(agent);
      setSelectedModel(defaultModelByAgent[agent] ?? "");
    };
    return (
      <WorkspaceAgentMenu
        agentOptions={agentOptions}
        selectedAgent={selectedAgent}
        onSelectAgent={handleSelectAgent}
        modelOptions={modelsByAgent[selectedAgent] ?? []}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
      />
    );
  },
};
const NoHarnessAvailable: Story = {
  id: "shared-workspaceagentmenu--no-harness-available",
  args: {
    agentOptions: [],
    selectedAgent: "",
    onSelectAgent: () => {},
    modelOptions: [],
    selectedModel: "",
    onSelectModel: () => {},
  },
};
const CommandDialogPlacementState: Story = {
  id: "shared-workspaceagentmenu--command-dialog-placement",
  fullscreen: true,
  render: () => {
    const [selectedAgent, setSelectedAgent] = useState("claude-code");
    const [selectedModel, setSelectedModel] = useState("claude-sonnet-4");
    const handleSelectAgent = (agent: string) => {
      setSelectedAgent(agent);
      setSelectedModel(defaultModelByAgent[agent] ?? "");
    };
    return (
      <Dialog.Root open size="lg" scrollBehavior="inside">
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content display="flex" flexDirection="column" maxH="calc(100% - 48px)">
            <Dialog.Header>
              <Dialog.Title>Run review</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body flex="1" minH="0">
              <Box h="3.5rem" overflow="hidden">
                <Stack gap="2xs">
                  <Text textStyle="label/S/medium">Harness</Text>
                  <WorkspaceAgentMenu
                    agentOptions={agentOptions}
                    selectedAgent={selectedAgent}
                    onSelectAgent={handleSelectAgent}
                    modelOptions={modelsByAgent[selectedAgent] ?? []}
                    selectedModel={selectedModel}
                    onSelectModel={setSelectedModel}
                    shouldDisableSingleAgentSwitch={false}
                  />
                </Stack>
              </Box>
            </Dialog.Body>
            <Dialog.Footer>
              <Button variant="ghost" size="sm">
                Cancel
              </Button>
              <Button variant="primary" size="sm">
                Run
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    );
  },
};

export default { title: "Product/Sessions/Agents and actions" };

export const Default = {
  name: "Agents and models",
  ...variants(meta, {
    Default: DefaultState,
    "Single agent": SingleAgent,
    "Long model list": LongModelList,
    "No models": NoModels,
    "Without model choice": WithoutModelChoice,
    "Without model choice locked agent": WithoutModelChoiceLockedAgent,
  }),
};

export const Disabled = {
  name: "Availability",
  ...variants(meta, {
    Disabled: DisabledState,
    "Disabled agent switch": DisabledAgentSwitch,
    "With disabled agent": WithDisabledAgent,
    Loading: Loading,
    "No selection": NoSelection,
    "No harness available": NoHarnessAvailable,
  }),
};

export const CommandDialogPlacement = {
  name: "Command dialog placement",
  fullscreen: true,
  ...frame(meta, CommandDialogPlacementState),
};

export const CopySessionId = {
  name: "Session actions",
  ...frame(SessionResourceActionsExamples.default, SessionResourceActionsExamples.CopySessionId),
};
