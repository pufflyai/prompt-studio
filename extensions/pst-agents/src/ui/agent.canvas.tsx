import { Button, Card, HStack, Stack, Text } from "@chakra-ui/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { MarkdownEditor, RichMessage } from "@pstdio/ui/rich-text";
import { useState } from "react";
import { learningProposalDecision, learningProposalTextFields } from "../learning-proposal-fields";
import { ActivityView } from "./activity-view";
import { SettingsView } from "./settings-view";

export default { title: "Agent/Activity and settings", fullscreen: true };
export function Agent() {
  const [settings, setSettings] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [draft, setDraft] = useState("");
  const [instructions, setInstructions] = useState("Help me maintain this project. Ask before contacting anyone.");
  const [memory, setMemory] = useState("Run focused checks before proposing a change.");
  const [prompt, setPrompt] = useState("Review the open tickets and tell me what needs attention.");
  return (
    <ChakraProvider value={psTheme}>
      {settings ? (
        <Stack h="100dvh" minH="0" gap="0">
          <Button size="sm" alignSelf="start" variant="ghost" onClick={() => setSettings(false)}>
            Back to Activity
          </Button>
          <SettingsView
            t={(_, fallback) => fallback ?? ""}
            instructions={
              <Stack gap="md">
                <Text>Instructions (SOUL.md)</Text>
                <MarkdownEditor
                  isEditable
                  ariaLabel="Instructions"
                  defaultState={instructions}
                  onChange={setInstructions}
                  fullWidth
                />
                <Button size="sm">Save</Button>
              </Stack>
            }
            memory={
              <Card.Root variant="outline">
                <Card.Body gap="md">
                  <RichMessage key={memory} defaultState={memory} fullWidth />
                  <MarkdownEditor
                    isEditable
                    ariaLabel="Memory entry"
                    defaultState={memory}
                    onChange={setMemory}
                    fullWidth
                  />
                  <HStack>
                    <Button size="sm">Save entry</Button>
                    <Button size="sm" variant="ghost" colorPalette="red" onClick={() => setMemory("")}>
                      Remove
                    </Button>
                  </HStack>
                </Card.Body>
              </Card.Root>
            }
            routines={
              <Card.Root variant="outline">
                <Card.Body gap="md">
                  <Text>Daily at 09:00 · Europe/Stockholm</Text>
                  <MarkdownEditor
                    isEditable
                    ariaLabel="Routine prompt"
                    defaultState={prompt}
                    onChange={setPrompt}
                    fullWidth
                  />
                  <Button size="sm">Save routine</Button>
                </Card.Body>
              </Card.Root>
            }
          />
        </Stack>
      ) : (
        <ActivityView
          t={(_, fallback) => fallback ?? ""}
          enabled={enabled}
          draft={draft}
          onDraft={setDraft}
          onSubmit={() => setDraft("")}
          onToggle={setEnabled}
          onSettings={() => setSettings(true)}
          onAction={() => {}}
          items={[
            {
              id: "finished",
              kind: "message",
              createdAt: "2026-12-11T09:00:00Z",
              actor: { name: "Project agent" },
              markdown: "Reviewed the open tickets and found two that need attention.",
              attention: {
                statusLabel: "Completed",
                actions: [
                  { id: "open", label: "Open session" },
                  { id: "reflect", label: "Reflect" },
                ],
              },
            },
          ]}
        />
      )}
    </ChakraProvider>
  );
}

export function LearningProposal() {
  const [decision, setDecision] = useState("");
  const [saved, setSaved] = useState(false);
  const fields = learningProposalTextFields({
    source: "Message example\n\nDocument test fixture limits.",
    before: "Run focused checks.",
    after: "---\nsource: project guidance\n---\n\nDocument test fixture limits.\n\n<!-- Review this source note. -->",
  });
  return (
    <ChakraProvider value={psTheme}>
      <Stack maxW="2xl" p="md">
        {saved ? (
          <Text>{decision === "approve" ? "Applied" : "Rejected"}</Text>
        ) : (
          <>
            <ParamEditor
              fullWidth
              params={[...fields, learningProposalDecision]}
              onChange={(id, value) => {
                if (id === "decision") setDecision(String(value ?? ""));
              }}
            />
            <Button alignSelf="end" size="sm" disabled={!decision} onClick={() => setSaved(true)}>
              Apply
            </Button>
          </>
        )}
      </Stack>
    </ChakraProvider>
  );
}
