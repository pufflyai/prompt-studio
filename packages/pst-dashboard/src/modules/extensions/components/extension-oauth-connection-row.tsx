import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExtensionOAuthStatusResponse, StartExtensionOAuthResponse } from "pst-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useActionError } from "@/shared/components/use-action-error";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import { type ConnectionDefinition, getExtensionConnectionOperations } from "../data/use-extension-connections";
import { ExtensionOAuthConnectionControls } from "./extension-oauth-connection-controls";

interface ExtensionOAuthConnectionRowProps {
  removalOnly?: boolean;
  authority: string;
  definition: ConnectionDefinition;
  projectId: string;
}

export const ExtensionOAuthConnectionRow = (props: ExtensionOAuthConnectionRowProps) => {
  const { authority, definition, projectId, removalOnly } = props;
  const owner = getRuntimeCollections();
  const api = getRuntimeApiClient(owner).extensions;
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState<"connect" | "disconnect">();
  const [prompt, setPrompt] = useState<StartExtensionOAuthResponse>();
  const { t } = useTranslation("projects");
  const { clearError, errorNotice, showError } = useActionError();
  const address = [projectId, definition.extensionId, definition.localId] as const;
  const current = () => getExtensionConnectionOperations(owner).authority() === authority;
  const queryClient = useQueryClient();
  const queryKey = ["extension-oauth-status", authority, ...address] as const;
  const query = useQuery<ExtensionOAuthStatusResponse>({
    enabled: !removalOnly,
    queryKey,
    queryFn: () => api.connectionOAuthStatus(...address),
    refetchOnWindowFocus: "always",
    refetchInterval: (query) => {
      if (query.state.data?.status === "authorizing") return 1_500;
      return query.state.data?.status === "connected" ? 15_000 : false;
    },
  });

  const showPrompt = (started: StartExtensionOAuthResponse) => {
    if (!current()) return;
    queryClient.setQueryData(queryKey, { status: "authorizing", attemptId: started.attemptId });
    setPrompt(started);
    if (!started.userCode) window.open(started.authorizationUrl, "_blank", "noopener,noreferrer");
  };
  const markDisconnected = () => {
    if (!current()) return;
    setPrompt(undefined);
    // Disabled instances allow deletion but have no active status endpoint.
    if (!removalOnly) return;
    setRemoved(true);
    queryClient.setQueryData(queryKey, { status: "disconnected" });
  };
  const change = async (action: "connect" | "disconnect") => {
    if (!current() || busy) return;
    const { accountId, accountOrigin } = getDashboardScopedQueries(owner).getScope();
    const expected = accountId && accountOrigin ? { accountId, managerOrigin: accountOrigin } : null;
    clearError();
    setBusy(action);
    try {
      if (action === "disconnect") {
        await api.disconnectConnectionOAuth(...address, expected);
        markDisconnected();
      } else {
        setPrompt(undefined);
        const started = await api.startConnectionOAuth(...address, expected);
        showPrompt(started);
      }
    } catch (cause) {
      if (current())
        showError({
          title: t("projectSettings.extensionsPanel.connections.actionFailed"),
          description: cause instanceof Error ? cause.message : String(cause),
        });
    } finally {
      if (current()) {
        if (!removalOnly) await query.refetch();
        setBusy(undefined);
      }
    }
  };

  const removalStatus = removed ? "disconnected" : undefined;
  const activePrompt =
    query.data?.status === "authorizing" && query.data.attemptId === prompt?.attemptId ? prompt : undefined;

  return (
    <ExtensionOAuthConnectionControls
      label={resolveLocalizableString(definition.label, definition.extensionId, undefined, owner, projectId)}
      removalOnly={removalOnly}
      status={removalOnly ? removalStatus : query.data?.status}
      authorizationFailed={
        !removalOnly && query.data && query.data.status !== "connected" && query.data.authorizationFailed
      }
      busy={busy}
      setupUrl={removalOnly ? undefined : definition.setupUrl}
      authorizationUrl={activePrompt?.authorizationUrl}
      userCode={activePrompt?.userCode}
      error={errorNotice}
      failed={!removalOnly && query.isError && !query.data}
      onRetry={() => void query.refetch()}
      onConnect={() => void change("connect")}
      onDisconnect={() => void change("disconnect")}
    />
  );
};
