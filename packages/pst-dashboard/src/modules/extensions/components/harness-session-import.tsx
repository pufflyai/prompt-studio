import { Button, Spinner, Stack, Text } from "@chakra-ui/react";
import { collectPages } from "@pstdio/sdk/client";
import { SelectionInput } from "@pstdio/ui/param-editor";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import type { AgentInfo } from "pst-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { loadAgents } from "@/shared/agents/load-agents";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { openCreatedSession, refreshSessionTrees } from "../extension-command-handler";
import { HarnessImportFields } from "./harness-import-fields";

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
        <ImportWorkspace key={agent.id} projectId={projectId} agent={agent} workbench={workbench} />
      ))}
    </Stack>
  );
};

const ImportWorkspace = (props: Props) => {
  const { projectId, agent } = props;
  const { t } = useTranslation("projects");
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const workspaces = useQuery({
    queryKey: ["import-workspaces", projectId],
    queryFn: ({ signal }) =>
      collectPages((page) => getApiClient().workspaces.query(projectId, page, { signal }), signal),
  });
  const items = (workspaces.data ?? []).filter(
    (item) => item.execution_kind === "local" && item.root_path && !item.archived && !item.deleted_at,
  );
  const workspaceId =
    items.find((item) => item.id === chosen)?.id ?? items.find((item) => item.is_default)?.id ?? items[0]?.id;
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
      {items.length > 1 && (
        <SelectionInput
          id={`${agent.id}-workspace`}
          name={t("harnessImport.workspace")}
          description=""
          fullWidth
          searchable
          disabled={busy}
          options={items.map((item) => ({ id: item.id, name: item.root_path || item.display_path || item.id }))}
          defaultValue={workspaceId ?? ""}
          onChange={(_, value) => setChosen(String(value))}
        />
      )}
      {workspaceId && (
        <SessionPicker key={workspaceId} {...props} workspaceId={workspaceId} busy={busy} setBusy={setBusy} />
      )}
    </Stack>
  );
};

interface PickerProps extends Props {
  workspaceId: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
}

const SessionPicker = (props: PickerProps) => {
  const { projectId, workspaceId, agent, workbench, busy, setBusy } = props;
  const { t } = useTranslation("projects");
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [imported, setImported] = useState<string[]>([]);
  const scope = { projectId, workspaceId, agent: agent.id };
  const history = useInfiniteQuery({
    queryKey: ["session-imports", scope],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => getApiClient().sessions.imports.listNative({ ...scope, cursor: pageParam }),
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const entries = history.data?.pages.flatMap((page) => page.sessions) ?? [];
  const sessions = [...new Map(entries.map((item) => [item.agentSessionId, item])).values()].filter(
    (item) => !imported.includes(item.agentSessionId),
  );
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      for (const agentSessionId of selected) {
        const result = await getApiClient().sessions.imports.native({ ...scope, agentSessionId });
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
          busy={busy}
          onSubmit={submit}
        />
      )}
      {history.hasNextPage && (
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
