import { Box, Button, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Info } from "lucide-react";
import { useState } from "react";
import { createSerializedPromptState } from "@/components/chat-ui/utils/editor-state";
import { MenuDisabledReason } from "@/components/overlays/menu-disabled-reason";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import { PromptEditor } from "./prompt-input";

const reason = "Stop active or queued work before deleting.";
const Preview = (props: { completion: "row" | "menu" | "selection" | "tab" }) => {
  const [ready, setReady] = useState(false);
  const [completed, setCompleted] = useState(false);
  return (
    <div className="pstdio-stack" style={{ width: "32rem", gap: "var(--pstdio-space-lg)" }}>
      <Text textStyle="label/S/regular">A new composer is loading. Keep using the session list.</Text>
      <Box role={props.completion === "tab" ? "tablist" : "listbox"} aria-label="Sessions">
        <ResourceContextMenu
          actions={[
            {
              key: "rename",
              label: "Rename session",
              onSelect: props.completion === "selection" ? () => setReady(true) : undefined,
            },
            {
              key: "delete",
              label: "Delete session",
              isDisabled: true,
              endContent: (
                <MenuDisabledReason
                  reason={reason}
                  onFocus={() => {
                    if (props.completion === "menu") setReady(true);
                  }}
                >
                  <Info size={14} />
                </MenuDisabledReason>
              ),
            },
          ]}
        >
          <Button
            role={props.completion === "tab" ? "tab" : "option"}
            aria-selected={false}
            variant="subtle"
            onFocus={() => {
              if (props.completion === "row" || props.completion === "tab") setReady(true);
            }}
          >
            Waiting for input
          </Button>
        </ResourceContextMenu>
      </Box>
      {(props.completion !== "selection" || ready) && (
        <PromptEditor
          defaultState={createSerializedPromptState("")}
          isEditable={ready}
          focusRequested={!completed}
          onFocusRequestComplete={() => setCompleted(true)}
        />
      )}
      <Text role="status">{completed ? "Loading finished" : "Composer loading"}</Text>
    </div>
  );
};
export default {
  title: "UI V1/Design system/Patterns/Editors/Prompt editor/Focus while loading",
  component: Preview,
  description:
    "Synthetic loading completes when the session row, tab or its Info explanation gets focus, or when Rename is selected. Keep chosen focus in an open menu; after selecting an action, the ready composer accepts input. Open the row menu with ContextMenu. The product adds no control or appearance.",
} satisfies CanvasMeta;
export const ChosenRow: CanvasFrame = { args: { completion: "row" } };
export const ChosenMenuHelp: CanvasFrame = { args: { completion: "menu" } };
export const SelectedMenuAction: CanvasFrame = { args: { completion: "selection" } };

export const ChosenTab: CanvasFrame = { args: { completion: "tab" } };
