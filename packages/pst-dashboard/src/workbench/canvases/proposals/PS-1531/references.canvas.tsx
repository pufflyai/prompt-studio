import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { Activity, type ReferenceSearch, ReferenceSearchContext, ResourceBadge } from "@pstdio/ui";
import { ChatInput, createSerializedPromptState } from "@pstdio/ui/chat-ui";
import { MessageSquare, Ticket } from "lucide-react";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";

export default { title: "Proposals/PS-1531 Resource references" };

const contexts = ["Chat", "Activity", "Standalone Activity"] as const;
const ticket = "PS-123 · Restore keyboard focus";
const session = "Review keyboard navigation";

const resources = [
  { id: "ticket", label: ticket, group: "Tickets", icon: "ticket", shorthand: "PS-123" },
  {
    id: "session",
    label: "green-fox · Review keyboard navigation",
    group: "Sessions",
    icon: "messages-square",
    shorthand: "green-fox",
  },
];

const search: ReferenceSearch = async (query) =>
  resources
    .filter((row) => row.label.toLowerCase().includes(query.toLowerCase()))
    .map((row) => ({ ...row, target: row.id, description: row.group, select: () => `#${row.shorthand}` }));

export const ReferenceFlow = () => {
  const [context, setContext] = useState<(typeof contexts)[number]>("Chat");
  const [draft, setDraft] = useState("Please check ");
  const [preview, setPreview] = useState<string>();
  const [sent, setSent] = useState(false);
  const [opened, setOpened] = useState(false);
  const linked = context !== "Standalone Activity";
  const heading = context === "Chat" ? session : "Activity · Keyboard audit";
  const parts = draft.split(/((?<!\S)#PS-123(?![\w-]))/g);
  const reset = () => {
    setDraft("Please check ");
    setPreview(undefined);
    setSent(false);
    setOpened(false);
  };
  return (
    <WorkbenchThemeProvider>
      <Stack gap="md" p="lg" maxW="document-content">
        <HStack flexWrap="wrap">
          {contexts.map((label) => (
            <Button
              key={label}
              size="xs"
              variant={context === label ? "solid" : "outline"}
              onClick={() => {
                reset();
                setContext(label);
              }}
            >
              {label}
            </Button>
          ))}
          <Button size="xs" variant="ghost" onClick={reset}>
            Reset
          </Button>
        </HStack>
        <Text textStyle="heading/S">{opened ? ticket : heading}</Text>
        {opened && (
          <Button alignSelf="start" variant="ghost" size="sm" onClick={() => setOpened(false)}>
            Back to {context}
          </Button>
        )}
        {!sent && (
          <Stack gap="xs">
            <Text textStyle="label/S/regular" color="fg.muted">
              Type # and select a ticket or session. In chat, click a badge to inspect it before sending.
            </Text>
            {context === "Chat" ? (
              <ReferenceSearchContext.Provider value={{ prune() {}, search, openReference: setPreview }}>
                <ChatInput
                  defaultState={createSerializedPromptState("Use the review skill for ", [0])}
                  commands={[
                    {
                      name: "/review",
                      skillName: "review",
                      description: "Review a ticket",
                      skillContent: "Check the ticket’s acceptance criteria before submitting a review.",
                    },
                  ]}
                  onSubmit={(text) => {
                    setDraft(text);
                    setSent(true);
                  }}
                />
                {preview && <Text>{resources.find((item) => item.id === preview)?.label}</Text>}
              </ReferenceSearchContext.Provider>
            ) : (
              <ReferenceSearchContext.Provider value={{ prune() {}, search }}>
                <Activity.Composer
                  variant="compact"
                  value={draft}
                  submitLabel="Comment"
                  onChange={setDraft}
                  onSubmit={() => setSent(true)}
                />
              </ReferenceSearchContext.Provider>
            )}
          </Stack>
        )}
        {sent && !opened && (
          <Text whiteSpace="pre-wrap">
            {parts.map((part, i) =>
              part === "#PS-123" ? (
                <ResourceBadge
                  key={parts.slice(0, i).join("")}
                  fileName={part}
                  size="sm"
                  icon={<Ticket size={12} />}
                  onSelect={() => setOpened(true)}
                  display="inline-flex"
                />
              ) : (
                part
              ),
            )}
          </Text>
        )}
        {sent && linked && parts.length > 1 && (
          <Stack gap="xs">
            <Text textStyle="label/S/regular" color="fg.muted">
              Related resources
            </Text>
            <Button size="sm" variant="ghost" alignSelf="start" onClick={() => setOpened(!opened)}>
              {opened ? <MessageSquare /> : <Ticket />}
              {opened ? session : ticket}
            </Button>
          </Stack>
        )}
      </Stack>
    </WorkbenchThemeProvider>
  );
};
