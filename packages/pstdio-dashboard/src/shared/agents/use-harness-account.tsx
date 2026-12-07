import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { AgentInfo } from "pstdio-api-contracts";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { useBrowserHarnessAccount } from "@/shared/agents/use-browser-harness-account";
import { createHarnessAccountCommandHandler } from "@/shared/chat/harness-account-command";

/** Account replies use a dedicated channel, outside commands and conversation history. */
export const useHarnessAccount = (
  agent: AgentInfo | undefined,
  options: { projectId?: string; model?: string } = {},
) => {
  const { projectId, model } = options;
  const { t } = useTranslation("projects");
  const queries = useQueryClient();
  const query = useQuery({
    queryKey: ["harness-authentication", projectId, agent?.id, model],
    queryFn: () => getApiClient().agents.authentication(agent!.id, { projectId, model }),
    enabled: agent?.availability.type === "INSTALLED",
    refetchInterval: 15_000,
  });
  const browser = useBrowserHarnessAccount(projectId, agent?.id, model);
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
      ? (["login", "logout"] as const).map((action) => ({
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
    authenticationError: query.isError,
    retryAuthentication: () => {
      void query.refetch();
    },
    checked: query.isSuccess,
    progress: browser.progress,
    commands,
    ...localCommands,
    notice: browser.error ? (
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <p className="dashboard-text-small" style={{ color: "var(--pstdio-fg-error)", fontWeight: 400 }}>
          {browser.error}
        </p>
        <SdkButton data-size="sm" data-variant="ghost" onClick={browser.dismissError}>
          {t("harnessAccount.close")}
        </SdkButton>
      </div>
    ) : null,
  };
};
