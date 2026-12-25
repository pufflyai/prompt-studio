import { Button } from "@chakra-ui/react";
import type { ChatRendererSnapshot, ControlValue } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import type { AgentInfo } from "pst-api-contracts";
import type { ReactNode } from "react";
import { dashboardCommandIds } from "@/shared/app/commands";
import type { NativeChatHostProps, NativeChatHostServices } from "@/workbench/public/extensions";
import type { WorkbenchCore } from "@/workbench/public/index";
import { nativeHarnessReady } from "./native-harness-readiness";
import { SessionHarnessSignIn } from "./session-harness-sign-in";
import { SessionHarnessUnavailable } from "./session-harness-unavailable";
import { useAgents } from "./use-agents";
import { useHarnessAccount } from "./use-harness-account";

const readHarness = (value: ControlValue | undefined) => {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("harnessId" in value)) return {};
  return { harnessId: value.harnessId, model: value.model };
};

const NativeHarnessSetup = (props: {
  account: ReturnType<typeof useHarnessAccount>;
  agent?: AgentInfo;
  workbench: WorkbenchCore;
}) => {
  const { account, agent, workbench } = props;
  if (agent?.availability.type !== "INSTALLED")
    return (
      <SessionHarnessUnavailable
        onReviewExtensions={() => void workbench.commands.executeCommand(dashboardCommandIds.openExtensions)}
      />
    );
  if (account.authenticationError)
    return (
      <AlertMessage
        role="alert"
        status="error"
        title="Could not check harness authentication."
        endElement={<Button onClick={account.retryAuthentication}>Retry</Button>}
      />
    );
  return <SessionHarnessSignIn name={agent.name} onLogin={() => account.start("login")} />;
};

export const useNativeHarnessAccount = (props: {
  workbench: WorkbenchCore;
  projectId?: string;
  binding: ChatRendererSnapshot["nativeHarnessAccount"];
  value: ControlValue | undefined;
  readOnly?: boolean;
  initializing?: boolean;
  streaming?: boolean;
  session: NativeChatHostProps["session"];
}): NativeChatHostServices["account"] => {
  const { workbench, projectId, binding, value, readOnly, session } = props;
  const harness = readHarness(value);
  const { data: agents = [], isSuccess: agentsChecked, isFetching, isFetchedAfterMount } = useAgents(projectId);
  const agent =
    binding && !readOnly && !binding.remote ? agents.find((agent) => agent.id === harness.harnessId) : undefined;
  const account = useHarnessAccount(agent, { projectId, model: harness.model });
  const ready =
    !props.initializing &&
    nativeHarnessReady({
      remote: binding?.remote,
      agentsChecked,
      agent,
      authenticationChecked: account.checked,
      status: account.authentication?.status,
      model: harness.model,
      authenticating: Boolean(account.progress),
    });
  if (!binding) return undefined;
  const selectionPending = Boolean(props.initializing || (!harness.harnessId && agents.length));
  // Absence is shown only when confirmed: not mid-response, not from a cached catalog this mount is still
  // rechecking, and not from a probe a slow or restarting backend left unanswered.
  const confirmedUnavailable =
    !props.streaming &&
    !(isFetching && !isFetchedAfterMount) &&
    agent?.availability.type !== "INSTALLED" &&
    !agent?.availability.inconclusive;
  const needsAuthentication =
    agent?.availability.type === "INSTALLED" &&
    (account.authenticationError || (account.checked && account.authentication?.status === "signed_out"));
  let setup: ReactNode;
  if (!binding.remote && !readOnly) {
    if (account.progress) setup = account.progress;
    else if (!selectionPending && agentsChecked && (confirmedUnavailable || needsAuthentication))
      setup = <NativeHarnessSetup account={account} agent={agent} workbench={workbench} />;
  }
  return {
    commands: account.commands,
    blocked: !ready,
    assertReady: () => {
      if (!ready) throw new Error("Sign in to an available harness before sending a message.");
    },
    isCommand: account.isCommand,
    submit: (text) =>
      account.submit(text, () => {
        if (session.getSnapshot().draft.text === text) session.changeDraft({ text: "" });
      }),
    progress: account.progress,
    notice: account.notice,
    setup,
  };
};
