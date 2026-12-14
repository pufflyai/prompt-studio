import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { AgentRun } from "./run-schema";
import { hash } from "./storage";

// The host scopes its submission keys to the current account, even for local projects.
export async function currentAdmissionOwner(ctx: ExtensionContextBase) {
  const { login, signInRequired } = await ctx.account.status();
  if (signInRequired) throw new Error("Sign in to the original account to recover this wake.");
  return hash(login ? JSON.stringify([login.managerOrigin, login.accountId]) : "local");
}

export async function requireAdmissionOwner(ctx: ExtensionContextBase, run: AgentRun) {
  if (run.triggerKind === "scheduled" && run.admissionOwner !== (await currentAdmissionOwner(ctx))) {
    throw new Error("Return to the original account or sign-in state to recover this wake.");
  }
}
