import { Button, Spinner, Stack, Text } from "@chakra-ui/react";
import { collectPages } from "@pstdio/sdk/client";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { AgentInfo } from "pst-api-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { loadAgents } from "@/shared/agents/load-agents";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { openCreatedSession, refreshSessionTrees } from "../extension-command-handler";
import { HarnessImportFields } from "./harness-import-fields";
import { discoverSessions } from "./session-discovery";

interface Props {
  projectId: string;
  agent: AgentInfo;
  workbench: WorkbenchModuleContext;
}

export const HarnessSessionImport = ({
  projectId,
  extensionId,
  workbench,
}: Omit<Props, "agent"> & { extensionId: string }) => {
  const { t } = useTranslation("projects");
  const agents = useQuery({
    queryKey: ["harness-import-agents", projectId],
    queryFn: ({ signal }) => loadAgents(getApiClient().agents, projectId, signal),
  });
  if (agents.isLoading) return <Spinner size="sm" />;
  if (agents.error)
    return (
      <Text role="alert" color="fg.error">
        {agents.error.message}
      </Text>
    );
  const owned = agents.data?.filter((agent) => agent.extensionId === extensionId && agent.supportsHistory);
  if (!owned?.length) return <Text>{t("harnessImport.unavailable")}</Text>;
  return (
    <Stack gap="md">
      {owned.map((agent) => (
        <ProjectHistory key={agent.id} projectId={projectId} agent={agent} workbench={workbench} />
      ))}
    </Stack>
  );
};

const ProjectHistory = (props: Props) => {
  const { projectId, agent } = props;
  const { t } = useTranslation("projects");

  const workspaces = useQuery({
    queryKey: ["import-workspaces", projectId],
    queryFn: ({ signal }) =>
      collectPages((page) => getApiClient().workspaces.query(projectId, page, { signal }), signal),
  });
  const items = (workspaces.data ?? [])
    .filter(
      (item) =>
        item.execution_kind === "local" &&
        item.root_path &&
        !item.archived &&
        !item.deleted_at &&
        !item.initializing &&
        !item.setup_error &&
        !item.provider_operation_kind &&
        (!item.provider_state || item.provider_state === "ready"),
    )
    .sort((a, b) => Number(b.is_default) - Number(a.is_default));
  const folders = new Map<string, string>();
  for (const item of items) if (item.root_path && !folders.has(item.root_path)) folders.set(item.root_path, item.id);
  const workspaceIds = [...folders.values()];
  return (
    <Stack gap="sm">
      <Text textStyle="label/SM">{agent.name}</Text>
      {workspaces.isSuccess && !items.length && <Text>{t("harnessImport.noFolder")}</Text>}
      {workspaces.isLoading && <Spinner size="sm" />}
      {workspaces.error && (
        <Text role="alert" color="fg.error">
          {workspaces.error.message}
        </Text>
      )}
      {workspaceIds.length > 0 && (
        <SessionPicker key={JSON.stringify([projectId, workspaceIds])} {...props} workspaceIds={workspaceIds} />
      )}
    </Stack>
  );
};

const SessionPicker = (props: Props & { workspaceIds: string[] }) => {
  const { projectId, workspaceIds, agent, workbench } = props;
  const [busy, setBusy] = useState(false);
  const { t } = useTranslation("projects");
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [imported, setImported] = useState<string[]>([]);
  const scope = { projectId, agent: agent.id };
  const history = useInfiniteQuery({
    queryKey: ["session-imports", scope, workspaceIds],
    initialPageParam: workspaceIds.map((workspaceId) => ({ workspaceId })),
    queryFn: ({ pageParam, signal }) =>
      discoverSessions(
        pageParam,
        (source) => getApiClient().sessions.imports.listNative({ ...scope, ...source }),
        signal,
      ),
    getNextPageParam: (page) => (page.next.length ? page.next : undefined),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const { fetchNextPage, isFetching, isError } = history;
  const entries = history.data?.pages.flatMap((page) => page.sessions) ?? [];
  const failures = new Set(history.data?.pages.flatMap((page) => page.failures));
  const byId = new Map<string, (typeof entries)[number]>();
  for (const item of entries) if (!byId.has(item.agentSessionId)) byId.set(item.agentSessionId, item);
  const sessions = [...byId.values()].filter((item) => !imported.includes(item.agentSessionId));
  // Pasted IDs may belong to a page we have not read yet.
  const unlisted = selected.some((id) => !byId.has(id));
  const searching = history.data?.pages.at(-1)?.next.find((source) => unlisted || !source.cursor);
  useEffect(() => {
    if (searching && !isFetching && !isError) void fetchNextPage();
  }, [searching, isFetching, isError, fetchNextPage]);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      for (const agentSessionId of selected) {
        const workspaceId = byId.get(agentSessionId)?.workspaceId ?? workspaceIds[0];
        const result = await getApiClient().sessions.imports.native({ ...scope, workspaceId, agentSessionId });
        setImported((previous) => [...previous, agentSessionId]);
        setSelected((previous) => previous.filter((value) => value !== agentSessionId));
        if (selected.length === 1) await openCreatedSession(workbench, projectId, result);
        else refreshSessionTrees(workbench);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="sm">
      {[...failures].map((message) => (
        <Text key={message} role="alert" color="fg.error">
          {message}
        </Text>
      ))}
      {history.error && (
        <Text role="alert" color="fg.error">
          {history.error.message}
        </Text>
      )}
      {history.isLoading ? (
        <Spinner size="sm" />
      ) : (
        <HarnessImportFields
          name={agent.name}
          sessions={sessions}
          selected={selected}
          onChange={setSelected}
          busy={busy || (unlisted && !!searching && !isError)}
          onSubmit={submit}
        />
      )}
      {!!searching && !isError && <Spinner size="sm" />}
      {history.hasNextPage && (!searching || isError) && (
        <Button
          size="sm"
          variant="ghost"
          alignSelf="start"
          loading={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {t("harnessImport.more")}
        </Button>
      )}
      {imported.length > 0 && <Text role="status">{t("harnessImport.done", { total: imported.length })}</Text>}
      {error && (
        <Text role="alert" color="fg.error">
          {error}
        </Text>
      )}
    </Stack>
  );
};
