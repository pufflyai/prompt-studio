import { Button, Stack, Text } from "@chakra-ui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { type LoadedAgent, UNCONFIRMED_AVAILABILITY_GRACE_MS } from "@/shared/agents/use-agents";
import { useBrowserHarnessAccount } from "@/shared/agents/use-browser-harness-account";
import { accountMenuActions, createHarnessAccountCommandHandler } from "@/shared/chat/harness-account-command";
import { HarnessAuthenticationRefreshError, refreshHarnessAuthentication } from "./harness-authentication-refresh";

/** Account replies use a dedicated channel, outside commands and conversation history. */
export const useHarnessAccount = (
  agent: LoadedAgent | undefined,
  options: { projectId?: string; model?: string } = {},
) => {
  const { projectId, model } = options;
  const { t } = useTranslation("projects");
  const queries = useQueryClient();
  const query = useQuery({
    queryKey: ["harness-authentication", projectId, agent?.id, model],
    queryFn: ({ queryKey }) =>
      refreshHarnessAuthentication(queries, queryKey, () =>
        getApiClient().agents.authentication(agent!.id, { projectId, model }),
      ),
    // While availability is unconfirmed, the server-side probe is unanswered too; keep the last result.
    enabled: agent?.availability.type === "INSTALLED" && agent.unconfirmedSince === undefined,
    refetchInterval: 15_000,
  });
  const browser = useBrowserHarnessAccount(projectId, agent?.id, model);
  // Refreshes that keep failing past the grace period are reported; shorter outages keep the last result.
  const failing =
    query.isLoadingError ||
    (query.isRefetchError &&
      query.error instanceof HarnessAuthenticationRefreshError &&
      query.errorUpdatedAt - query.error.firstFailedAt >= UNCONFIRMED_AVAILABILITY_GRACE_MS);
  const authentication = query.data;
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: ["harness-authentication"] }),
      queries.invalidateQueries({ queryKey: ["agent-models"] }),
    ]).then(() => {});
  const start = (action: "login" | "logout") => {
    if (!authentication || !agent) {
      const error = new Error(t("harnessAccount.unavailable"));
      browser.reportError(error.message);
      return error;
    }
    browser.start(action, agent.name, refresh);
  };
  const localCommands = createHarnessAccountCommandHandler({
    start,
    rejectArguments: (action) => {
      const message = t("harnessAccount.noArguments", { command: `/${action}` });
      browser.reportError(message);
      return new Error(message);
    },
  });
  const commands =
    agent?.availability.type === "INSTALLED"
      ? accountMenuActions(authentication).map((action) => ({
          name: `/${action}`,
          description: t(`harnessAccount.${action}`),
          onSelect: () => start(action),
        }))
      : [];
  return {
    start,
    authentication,
    checking:
      agent?.availability.type === "INSTALLED" && (query.isPending || (query.isFetching && query.data === undefined)),
    authenticationError: failing,
    retryAuthentication: () => {
      void query.refetch();
    },
    checked: query.isSuccess || (query.isRefetchError && !failing),
    progress: browser.progress,
    commands,
    ...localCommands,
    notice: browser.error ? (
      <Stack gap="xs">
        <Text color="fg.error" textStyle="paragraph/S/regular">
          {browser.error}
        </Text>
        <Button size="sm" variant="ghost" onClick={browser.dismissError}>
          {t("harnessAccount.close")}
        </Button>
      </Stack>
    ) : null,
  };
};
