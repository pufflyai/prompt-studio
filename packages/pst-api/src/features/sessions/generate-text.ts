import type { ExtensionSessionsApi } from "pst-api-contracts/extension-kernel";
import { readCurrentHarness } from "../harnesses/read-current-harness";
import type { SessionsRouteDeps } from "./deps";
import { profilePrompt } from "./profile-prompt";

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 300_000;

/** Answers one prompt with the chosen model. It creates no session, activity or usage record. */
export const generateText = async (
  deps: Pick<SessionsRouteDeps, "harnessRegistry">,
  projectId: string,
  request: Parameters<ExtensionSessionsApi["generateText"]>[0],
  signal?: AbortSignal,
) => {
  const { harness: selected, system, prompt } = request;
  if (!prompt.trim()) throw new Error("Enter a prompt.");
  const deadline = AbortSignal.timeout(Math.min(request.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS));
  const result = await readCurrentHarness(deps.harnessRegistry, selected.harnessId, { projectId }, (harness) =>
    harness.generateText(
      {
        system,
        prompt: profilePrompt(prompt, selected.instructions),
        model: selected.model,
        params: selected.params,
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      },
      { projectId },
    ),
  );
  if (!result) throw new Error("The selected harness is not enabled for this project.");
  return { text: result.text };
};
