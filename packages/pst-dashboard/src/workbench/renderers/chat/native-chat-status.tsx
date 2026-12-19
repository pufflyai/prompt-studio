import { Box, Button, Flex, Text } from "@chakra-ui/react";
import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import type { NativeChatHostServices } from "./native-chat-host";

interface NativeChatNoticesProps {
  host: NativeChatHostServices;
  state: ReturnType<ChatSession["getViewSnapshot"]>;
  session: ChatSession;
}
export const NativeChatNotices = ({ host, state }: Omit<NativeChatNoticesProps, "session">) => {
  const { notice } = state.conversation;
  return (
    <>
      {host.account?.notice}
      {(host.messages ?? state.messages).length > 0 ? (host.account?.setup ?? host.account?.progress) : null}
      {host.linkNotice}
      {notice ? <Text>{notice}</Text> : null}
    </>
  );
};

export const NativeChatErrors = ({ state, session }: Omit<NativeChatNoticesProps, "host">) => {
  const { t: translate } = useWorkbenchTranslation();
  const failures = state.pending?.filter((item) => item.failure && !item.failureDismissed && !item.unresolved);
  if (!state.error && !failures?.length) return null;
  return (
    <Box position="relative" h="0">
      <ActionErrorSlot edge="above">
        {failures?.map((item) => (
          <AlertMessage
            key={item.message.id}
            compact
            status="error"
            title={translate("messageNotSent")}
            onClose={() => session.dismissSubmission(item.message.id)}
          >
            {item.failure}
          </AlertMessage>
        ))}
        {state.error ? (
          <AlertMessage
            role="alert"
            status="error"
            title={translate(state.canRefreshError ? "refreshConversationFailed" : "conversationActionFailed")}
            onClose={session.dismissError}
            endElement={
              state.canRefreshError ? <Button onClick={session.reconnect}>{translate("retry")}</Button> : undefined
            }
          >
            {state.error}
          </AlertMessage>
        ) : null}
      </ActionErrorSlot>
    </Box>
  );
};
export const NativeChatComposerHeader = (
  props: Omit<NativeChatNoticesProps, "host"> & { unresolved: boolean; startingSession: boolean },
) => {
  const { t: translate } = useWorkbenchTranslation();
  const { state, session, unresolved, startingSession } = props;
  return (
    <>
      <NativeChatErrors state={state} session={session} />
      {unresolved ? (
        <Flex align="center" gap="xs" wrap="wrap">
          <Text role="status" textStyle="label/XS" color="fg.muted">
            {translate(startingSession ? "checkSessionsBeforeStarting" : "checkLastMessageBeforeSending")}
          </Text>
          <Button size="xs" variant="ghost" onClick={() => void session.resumeSending()}>
            {translate("resumeSending")}
          </Button>
        </Flex>
      ) : null}
    </>
  );
};

interface NativeChatResourcesProps {
  resources: ChatRendererSnapshot["resources"];
  run: ChatSession["run"];
}
export const NativeChatResources = ({ resources, run }: NativeChatResourcesProps) =>
  resources?.length ? (
    <Flex gap="xs">
      {resources.map((resource) => (
        <Button
          key={resource.id}
          variant="ghost"
          size="xs"
          onClick={() => void run({ type: "openResource", id: resource.id }).catch(() => undefined)}
        >
          {resource.label}
          {resource.additions === undefined ? null : <Text color="fg.success">+{resource.additions}</Text>}
          {resource.deletions === undefined ? null : <Text color="fg.error">−{resource.deletions}</Text>}
        </Button>
      ))}
    </Flex>
  ) : null;
