import type { Context } from "hono";
import type { AppBindings } from "../../types";
import type { ExtensionsRouteDeps } from "../extensions/deps";

export const resolveHttpInvocationAuthority = async (
  deps: Pick<ExtensionsRouteDeps, "invocationAuthority">,
  c: Context<AppBindings>,
  projectId: string,
  ownerConfirmed = false,
) => {
  const token = c.req.header("x-pstdio-invocation-token");
  // An invalid credential can never fall back to owner identity.
  if (token)
    return (await deps.invocationAuthority.verify(token, projectId)) ?? deps.invocationAuthority.anonymous(projectId);
  return ownerConfirmed && c.get("invocationHuman")
    ? deps.invocationAuthority.human(projectId)
    : deps.invocationAuthority.anonymous(projectId);
};
