import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { MessageSquare, Ticket } from "lucide-react";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";

export default { title: "Proposals/PS-1531 Resource references" };

const contexts = ["Chat", "Activity", "Standalone Activity"] as const;
const ticket = "PS-123 · Restore keyboard focus";
const session = "Review keyboard navigation";

export const ReferenceFlow = () => {
  const [context, setContext] = useState<(typeof contexts)[number]>("Chat");
  const [draft, setDraft] = useState("Please check #PS-12");
  const [sent, setSent] = useState(false);
  const [opened, setOpened] = useState(false);
  const linked = context !== "Standalone Activity";
  const heading = context === "Chat" ? session : "Activity · Keyboard audit";
  const parts = draft.split(/((?<!\S)#PS-123(?![\w-]))/g);
  const reset = () => {
    setDraft("Please check #PS-12");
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
            {/(^|\s)#[\w-]*$/.test(draft) && "#PS-123".startsWith(draft.slice(draft.lastIndexOf("#"))) && (
              <Button
                size="sm"
                alignSelf="start"
                variant="outline"
                onClick={() => setDraft(`${draft.slice(0, draft.lastIndexOf("#"))}#PS-123`)}
              >
                <Ticket />
                {ticket}
              </Button>
            )}
            <Activity.Composer
              variant={context === "Chat" ? "standalone" : "compact"}
              value={draft}
              submitLabel={context === "Chat" ? "Send" : "Comment"}
              onChange={setDraft}
              onSubmit={() => setSent(true)}
            />
          </Stack>
        )}
        {sent && !opened && (
          <Text whiteSpace="pre-wrap">
            {parts.map((part, i) =>
              part === "#PS-123" ? (
                <Button
                  key={parts.slice(0, i).join("")}
                  size="xs"
                  variant="plain"
                  textDecoration="underline"
                  onClick={() => setOpened(true)}
                >
                  {part}
                </Button>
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
