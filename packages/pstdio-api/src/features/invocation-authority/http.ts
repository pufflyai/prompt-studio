import type { Context } from "hono";
import type { InvocationAuthority } from "pstdio-api-contracts/extension-kernel";
import type { AppBindings } from "../../types";
import type { ExtensionsRouteDeps } from "../extensions/deps";

export const resolveHttpCommandAuthority = (
  deps: Pick<ExtensionsRouteDeps, "invocationAuthority">,
  c: Context<AppBindings>,
  projectId: string,
  ownerConfirmed = false,
): { authority: InvocationAuthority; signal?: AbortSignal } => {
  const token = c.req.header("x-pstdio-invocation-token");
  // An invalid credential can never fall back to owner identity.
  if (token !== undefined)
    return (
      deps.invocationAuthority.resolve(token, projectId) ?? { authority: deps.invocationAuthority.anonymous(projectId) }
    );
  const authority =
    ownerConfirmed && c.get("invocationHuman")
      ? deps.invocationAuthority.human(projectId)
      : deps.invocationAuthority.anonymous(projectId);
  return { authority };
};
