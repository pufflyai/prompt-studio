import { Button, Stack, Text } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";

interface ProjectSetupStatusProps {
  error: string;
  retrying?: boolean;
  toolsOnly?: boolean;
  onRetry: () => void;
}

// Setup can fail on the folder or on the default extension download, which needs a network.
// A person who never reads the docs needs the fix where they see the problem.
export const ProjectSetupStatus = (props: ProjectSetupStatusProps) => {
  const { error, retrying, onRetry } = props;

  return (
    <ActionErrorSlot>
      <AlertMessage
        key={JSON.stringify([error, Boolean(retrying)])}
        compact
        status="error"
        variant="subtle"
        role="alert"
        title={props.toolsOnly ? "Tool setup did not finish" : "Project setup did not finish"}
        endElement={
          <Button loading={retrying} onClick={onRetry}>
            Retry setup
          </Button>
        }
      >
        <Stack gap="xs" minW="0">
          {props.toolsOnly ? (
            <Text>
              You can keep using this folder. Fix the problem below, then retry to finish setting up your tools.
            </Text>
          ) : (
            <Text>
              Agents and extension commands cannot run in this folder until setup finishes. Fix the problem below, then
              retry. If it mentions the extension registry, check that this computer is online.
            </Text>
          )}
          <Text textStyle="mono/XS" whiteSpace="pre-wrap" wordBreak="break-word">
            {error}
          </Text>
        </Stack>
      </AlertMessage>
    </ActionErrorSlot>
  );
};
