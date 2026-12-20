import { sessionBrowserId } from "@pstdio/sdk/extensions";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { getApiClient } from "@/lib/api";
import { useApiFileParts, useApiFileUrls } from "@/lib/api-file-url";
import { useNativeHarnessAccount } from "@/shared/agents/use-native-harness-account";
import type { NativeChatHostProps } from "@/workbench/public/extensions";
import type { WorkbenchCore } from "@/workbench/public/index";
import { nativeChatFileAllowed } from "./native-chat-files";
import { steerNativeChat } from "./native-chat-steering";
import { loadSkillCommands } from "./skill-commands";
import { useSessionLinks } from "./use-session-links";

interface DashboardChatHostProps extends NativeChatHostProps {
  workbench: WorkbenchCore;
  projectId?: string;
}

// Keep the component at module scope so the compiler can retain unchanged host services.
const DashboardChatHost = ({
  workbench,
  projectId,
  session,
  values,
  attachments = [],
  extensionId,
  children,
  linkHandler,
  sourceRegion,
  sourcePlacement,
}: DashboardChatHostProps) => {
  const {
    conversation,
    messages: presented,
    initializing,
  } = useSyncExternalStore(session.subscribeToView, session.getViewSnapshot, session.getViewSnapshot);
  const messages = useApiFileParts(presented, (url) => nativeChatFileAllowed(url, projectId, extensionId));
  const attachmentUrls = useApiFileUrls([
    ...new Set(
      attachments.flatMap(({ url }) => (url && nativeChatFileAllowed(url, projectId, extensionId) ? [url] : [])),
    ),
  ]);
  const links = useSessionLinks(workbench, projectId, conversation.workspaceId, linkHandler, {
    sourceRegion,
    sourcePlacement,
  });
  const account = useNativeHarnessAccount({
    workbench,
    projectId,
    session,
    readOnly: conversation.readOnly,
    initializing,
    streaming: conversation.streaming,
    binding: conversation.nativeHarnessAccount,
    value: conversation.nativeHarnessAccount ? values[conversation.nativeHarnessAccount.controlId] : undefined,
  });
  const showSkills = Boolean(
    projectId &&
      conversation.nativeHarnessAccount &&
      !conversation.nativeHarnessAccount.remote &&
      !conversation.readOnly,
  );
  const skills = useQuery({
    queryKey: ["chat-skills", projectId],
    enabled: showSkills,
    queryFn: ({ signal }) =>
      loadSkillCommands((cursor) => getApiClient().skills.query(projectId!, { cursor, limit: 100 }), signal),
    staleTime: 30_000,
  });
  return children({
    refreshSkills: showSkills
      ? () => {
          void skills.refetch({ cancelRefetch: false });
        }
      : undefined,
    skillCommands: showSkills ? skills.data : undefined,
    messages,
    attachments: attachments.map((attachment) => ({
      ...attachment,
      ...(attachment.url && attachmentUrls.has(attachment.url) ? { url: attachmentUrls.get(attachment.url) } : {}),
    })),
    linkHandler: conversation.nativeLinks ? links.handler : linkHandler,
    linkNotice: conversation.nativeLinks ? links.notice : undefined,
    steer: extensionId === sessionBrowserId ? steerNativeChat : undefined,
    account,
  });
};

export const createDashboardChatHost = (workbench: WorkbenchCore, projectId?: string) =>
  function BoundDashboardChatHost(props: NativeChatHostProps) {
    return <DashboardChatHost {...props} workbench={workbench} projectId={projectId} />;
  };
