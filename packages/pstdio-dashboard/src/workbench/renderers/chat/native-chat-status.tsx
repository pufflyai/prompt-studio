import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import { ActionErrorSlot, AlertMessage, UnresolvedSubmission } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import type { NativeChatHostServices } from "./native-chat-host";

interface NativeChatNoticesProps {
  host: NativeChatHostServices;
  state: ReturnType<ChatSession["getSnapshot"]>;
  session: ChatSession;
}
export const NativeChatNotices = ({ host, state }: Omit<NativeChatNoticesProps, "session">) => {
  const { notice } = state.conversation;
  return (
    <>
      {host.account?.notice}
      {(host.messages ?? state.messages).length > 0 ? (host.account?.setup ?? host.account?.progress) : null}
      {host.linkNotice}
      {notice ? <p>{notice}</p> : null}
    </>
  );
};

export const NativeChatErrors = ({ state, session }: Omit<NativeChatNoticesProps, "host">) => {
  const failures = state.pending?.filter(
    (item) => item.failure && !item.failureDismissed && (!item.unresolved || item.unresolved.recovery.isRetained()),
  );
  if (!state.error && !failures?.length) return null;
  return (
    <div style={{ position: "relative", height: 0 }}>
      <ActionErrorSlot edge="above">
        {failures?.map((item) =>
          item.unresolved ? (
            <UnresolvedSubmission
              key={item.message.id}
              submission={item.unresolved}
              onInspect={session.inspectResources}
              onClose={() => session.dismissSubmission(item.message.id)}
              onDiscard={() => session.discardUnresolvedSubmission(item.message.id)}
            />
          ) : (
            <AlertMessage
              key={item.message.id}
              compact
              status="error"
              title="Message not sent"
              onClose={() => session.dismissSubmission(item.message.id)}
            >
              {item.failure}
            </AlertMessage>
          ),
        )}
        {state.error ? (
          <AlertMessage
            role="alert"
            status="error"
            title={state.canRefreshError ? "Could not refresh conversation" : "Conversation action failed"}
            onClose={session.dismissError}
            endElement={state.canRefreshError ? <SdkButton onClick={session.reconnect}>Retry</SdkButton> : undefined}
          >
            {state.error}
          </AlertMessage>
        ) : null}
      </ActionErrorSlot>
    </div>
  );
};
export const NativeChatComposerHeader = (props: Omit<NativeChatNoticesProps, "host">) => (
  <NativeChatErrors state={props.state} session={props.session} />
);

interface NativeChatResourcesProps {
  resources: ChatRendererSnapshot["resources"];
  run: ChatSession["run"];
}
export const NativeChatResources = ({ resources, run }: NativeChatResourcesProps) =>
  resources?.length ? (
    <div style={{ display: "flex", gap: "var(--pstdio-space-md)" }}>
      {resources.map((resource) => (
        <SdkButton
          key={resource.id}
          data-variant="ghost"
          data-size="xs"
          onClick={() => void run({ type: "openResource", id: resource.id }).catch(() => undefined)}
        >
          {resource.label}
          {resource.additions === undefined ? null : (
            <p style={{ color: "var(--pstdio-fg-success)" }}>+{resource.additions}</p>
          )}
          {resource.deletions === undefined ? null : (
            <p style={{ color: "var(--pstdio-fg-error)" }}>−{resource.deletions}</p>
          )}
        </SdkButton>
      ))}
    </div>
  ) : null;
