import { HStack } from "@chakra-ui/react";
import { useState } from "react";
import { ChatInput } from "@/components/chat-ui/components/chat-input";
import { createSerializedPromptState } from "@/components/chat-ui/utils/editor-state";
import { HarnessModelMenu } from "@/components/param-editor/harness-model-menu";
import { HarnessParamInlineControls } from "@/components/param-editor/harness-param-inline-controls";
import type { HarnessParamValues } from "@/components/param-editor/harness-param-values";
import { createExamples } from "../../create-examples";

const meta = {};

export const CompactComposer = () => {
  const [model, setModel] = useState("sonnet");
  const [overrides, setOverrides] = useState<HarnessParamValues>({});
  return (
    <ChatInput
      defaultState={createSerializedPromptState("Keep this draft")}
      actions={
        <HStack gap="2xs" minW="0">
          <HarnessModelMenu
            agentOptions={[{ value: "claude", label: "Claude Code" }]}
            selectedAgent="claude"
            onSelectAgent={() => {}}
            modelOptions={[
              { value: "sonnet", label: "Sonnet" },
              { value: "opus", label: "Opus" },
            ]}
            selectedModel={model}
            onSelectModel={setModel}
            size="xs"
          />
          <HarnessParamInlineControls
            schema={{
              effort: {
                type: "select",
                label: "Reasoning effort",
                defaultValue: "medium",
                options: [
                  { value: "medium", label: "Medium", icon: "level-mid" },
                  { value: "high", label: "High", icon: "level-high" },
                ],
              },
            }}
            defaults={{ effort: "medium" }}
            overrides={overrides}
            onOverridesChange={setOverrides}
            size="xs"
          />
        </HStack>
      }
    />
  );
};

export const HarnessComposerControlsExamples = createExamples(meta, { CompactComposer });
