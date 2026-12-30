import { teamInviteSecretSchema } from "pst-sync-contracts";
import { z } from "zod";
import type { createManagerAuthentication } from "./manager-authentication";
import { DeviceAccessDenied } from "./renewal-errors";
import { invitationHeaders as headers, invitationPage } from "./team-invitation-page";
import { TeamMembershipDenied } from "./teams";

type Authentication = ReturnType<typeof createManagerAuthentication>;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers });

export const teamInvitationWeb = async (auth: Authentication, address: string, request: Request, path: string) => {
  if (path === "/v1/team-invitation/sign-in-error" && request.method === "GET")
    return new Response(null, {
      status: 303,
      headers: { ...headers, location: `${address}/v1/team-invitation?sign-in=retry` },
    });
  if (path === "/v1/team-invitation" && request.method === "GET")
    return new Response(invitationPage, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  const action = /^\/v1\/team-invitation\/(inspect|accept)$/.exec(path)?.[1];
  if (!action || request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (request.headers.get("origin") !== new URL(address).origin) return json({ error: "Origin denied" }, 403);

  try {
    const { secret } = z.strictObject({ secret: teamInviteSecretSchema }).parse(await request.json());
    const operation = action === "inspect" ? auth.teamInvitation.inspect : auth.teamInvitation.accept;
    try {
      return json(await operation(request.headers, secret));
    } catch (error) {
      if (!(error instanceof DeviceAccessDenied)) throw error;
      if (action === "accept") return json({ error: "Sign in first" }, 401);
      const { provider, ...invitation } = await auth.teamInvitation.beforeSignIn(secret);
      const providers = (["google", "microsoft", "github"] as const).filter(
        (name) => auth.supportsSignIn(name) && (!provider || provider === name),
      );
      return json({ error: "Sign in first", ...invitation, providers }, 401);
    }
  } catch (error) {
    if (error instanceof TeamMembershipDenied) return json({ error: error.message }, error.status);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Invalid request" }, 400);
    throw error;
  }
};
