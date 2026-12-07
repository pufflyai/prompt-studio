import { AlertMessage } from "@pstdio/ui";
import type { ChatLinkHandler } from "@pstdio/ui/chat-ui";
import { useState } from "react";
import { asSyncedRows, eq, getCollection, useLiveQuery } from "@/lib/sync/collections";
import { buildDashboardWorkspaceOptionsFromRows } from "@/shared/workspaces/workspace-options";
import type { WorkbenchCore } from "../../workbench/model";
import type { NativeChatHostProps } from "../../workbench/renderers/chat/native-chat-host";
import { composeNativeChatLinks } from "./native-chat-links";
import { createSessionLinkHandler } from "./session-link-handler";

export const useSessionLinks = (
  workbench: WorkbenchCore,
  projectId: string | undefined,
  workspaceId: string | null | undefined,
  provider: ChatLinkHandler | undefined,
  source?: Pick<NativeChatHostProps, "sourceRegion" | "sourcePlacement">,
) => {
  const [error, setError] = useState<{ message: string; fallback?: { label: string; open(): Promise<void> } } | null>(
    null,
  );
  // Messages can render before the workspace syncs. A new row makes a new handler, so paths resolve again.
  const { data } = useLiveQuery(
    (q) =>
      workspaceId
        ? q
            .from({ w: getCollection("workspaces") })
            .where(({ w }) => eq(w.id, workspaceId))
            .select(({ w }) => ({ ...w }))
        : undefined,
    [workspaceId],
  );
  const [workspace] = buildDashboardWorkspaceOptionsFromRows({ workspaces: asSyncedRows(data) ?? [] }, projectId);
  const host = createSessionLinkHandler({
    workbench,
    projectId,
    workspace,
    origin: window.location.origin,
    ...source,
    onError: (message, fallback) => setError({ message, fallback }),
  });
  return {
    handler: composeNativeChatLinks(provider, host),
    notice: error ? (
      <AlertMessage status="error" title="Could not open link" onClose={() => setError(null)}>
        {error.message}
        {error.fallback && (
          <SdkButton
            data-size="xs"
            data-variant="outline"
            onClick={() => {
              setError(null);
              void error.fallback?.open();
            }}
          >
            {error.fallback.label}
          </SdkButton>
        )}
      </AlertMessage>
    ) : null,
  };
};

import { Button as SdkButton } from "@ui-sdk/react/button";
