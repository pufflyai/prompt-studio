import { Box, Button, Heading, HStack, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, ScopedPopover as Popover, Portal } from "@pstdio/ui";
import { useState } from "react";
import { type HomeIdea, type HomeIdeaId, homeIdeas } from "../home-ideas";
import { HomeIcon } from "./home-icon";

interface HomeIdeasPanelProps {
  selected: HomeIdea;
  onSelect: (idea: HomeIdea) => void;
  onBuild: (idea: HomeIdeaId) => Promise<void>;
}

const wording = {
  build: { action: "Build this!", error: "Could not start building" },
  explore: { action: "Get ideas", error: "Could not explore ideas" },
} as const;

/** One main action for the chosen idea, then every idea as a row. Choosing a row changes the picture beside them. */
export const HomeIdeasPanel = ({ selected, onSelect, onBuild }: HomeIdeasPanelProps) => {
  const [pending, setPending] = useState<HomeIdeaId>();
  const [error, setError] = useState<string>();
  const choose = (idea: HomeIdea) => {
    setError(undefined);
    onSelect(idea);
  };
  const build = async () => {
    if (pending) return;
    setPending(selected.id);
    setError(undefined);
    try {
      await onBuild(selected.id);
    } catch (error) {
      // Another idea may be chosen by now. The message belongs to the one that failed.
      onSelect(selected);
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(undefined);
    }
  };
  const { action, error: errorTitle } = wording[selected.kind];
  return (
    <Stack as="section" aria-label="Home page ideas" gap="xl" minW="0">
      <Popover.Root
        open={error !== undefined}
        onOpenChange={({ open }) => {
          if (!open) setError(undefined);
        }}
        positioning={{ placement: "bottom-start" }}
      >
        <HStack>
          <Popover.Trigger asChild>
            <Button
              variant="primary"
              loading={pending === selected.id}
              disabled={Boolean(pending)}
              onClick={() => void build()}
            >
              {action}
            </Button>
          </Popover.Trigger>
        </HStack>
        {error !== undefined && (
          <Portal>
            <Popover.Positioner>
              <Popover.Content aria-label={errorTitle} p="0" w="popover-panel" maxW="90vw">
                <AlertMessage role="alert" status="error" title={errorTitle} onClose={() => setError(undefined)}>
                  {error}
                </AlertMessage>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        )}
      </Popover.Root>
      <Stack gap="0" borderTopWidth="1px" borderColor="border.subtle">
        {homeIdeas.map((idea) => {
          const current = idea.id === selected.id;
          return (
            <Box key={idea.id} borderBottomWidth="1px" borderColor="border.subtle" py="2xs">
              <Button
                variant="ghost"
                w="full"
                h="auto"
                px="sm"
                py="sm"
                justifyContent="space-between"
                textAlign="start"
                whiteSpace="normal"
                aria-label={idea.title}
                aria-pressed={current}
                onClick={() => choose(idea)}
              >
                <Stack gap="2xs" minW="0">
                  <Heading as="h2" textStyle="label/M/medium">
                    {idea.title}
                  </Heading>
                  <Text textStyle="paragraph/S/regular" color="fg.muted">
                    {idea.description}
                  </Text>
                </Stack>
                {current && <HomeIcon name="check" />}
              </Button>
            </Box>
          );
        })}
      </Stack>
    </Stack>
  );
};
