import type { ReportFailure } from "pst-service-telemetry";
import { identitySchema, managedExtensionHostHeader, managedExtensionHostVersion } from "pst-sync-contracts";
import { z } from "zod";
import { deviceHttp } from "./device-http";
import type { createManagerAuthentication } from "./manager-authentication";
import { nativeLogin } from "./native-login";
import { previewWeb } from "./preview-web";
import { projectDeletionServiceHttp } from "./project-deletion-http";
import { EnvironmentAccessDenied, EnvironmentAccessFailure } from "./renewal-errors";
import { teamInvitationWeb } from "./team-invitation-web";

type Authentication = ReturnType<typeof createManagerAuthentication>;
const signInProviders = (auth: Authentication) => ({
  microsoft: auth.supportsSignIn("microsoft"),
  github: auth.supportsSignIn("github"),
  google: auth.supportsSignIn("google"),
});
const renewal = z.strictObject({
  workbenchId: identitySchema,
  accountId: identitySchema.optional(),
  grantId: identitySchema.optional(),
});
const json = (body: unknown, status = 200, headers?: ConstructorParameters<typeof Headers>[0]) =>
  Response.json(body, {
    status,
    headers: { ...Object.fromEntries(new Headers(headers)), "cache-control": "no-store" },
  });
const unauthorized = () => json({ error: "Authentication unavailable" }, 401, { "www-authenticate": "Bearer" });

type RenewalLog = (event: { event: "environment_access.failed"; category: "database" | "signing" | "service" }) => void;

const renewAccess = async (auth: Authentication, request: Request, log: RenewalLog, report: ReportFailure) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { allow: "POST" });
  const token = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return unauthorized();
  let input: z.infer<typeof renewal>;
  try {
    input = renewal.parse(await request.json());
  } catch {
    return unauthorized();
  }
  try {
    return json(
      await auth.renew(
        token,
        input.workbenchId,
        input.accountId,
        input.grantId,
        request.headers.get(managedExtensionHostHeader) === managedExtensionHostVersion,
      ),
    );
  } catch (error) {
    if (error instanceof EnvironmentAccessDenied) return unauthorized();
    const category = error instanceof EnvironmentAccessFailure ? error.category : "service";
    report(`renewal_${category}_failed`);
    log({
      event: "environment_access.failed",
      category,
    });
    return json({ error: "Environment access service unavailable" }, 503);
  }
};

const betterAuth = async (auth: Authentication, basePath: string, request: Request, report: ReportFailure) => {
  // The proxy removed the manager's path; Better Auth routes and signs URLs with it.
  const url = new URL(request.url);
  url.pathname = `${basePath}${url.pathname}`;
  const response = await auth.handler(basePath ? new Request(url.href, request) : request);
  if (response.status < 500) return response;
  await response.body?.cancel().catch(() => {});
  if (!request.signal.aborted) report("request_exception");
  return json({ error: "Account manager unavailable" }, 503);
};

export const createManagerHandler = (
  auth: Authentication,
  origin: string,
  log: RenewalLog = (event) => console.error(JSON.stringify(event)),
  report: ReportFailure = () => {},
  added: (request: Request, path: string) => Promise<Response | null> = async () => null,
) => {
  const address = new URL(origin);
  const basePath = address.pathname.replace(/\/+$/, "");
  const managerAddress = `${address.origin}${basePath}`;
  const handle = async (request: Request) => {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/v1/preview/")) return previewWeb(auth, request);
    if (path.startsWith("/api/auth/")) return betterAuth(auth, basePath, request, report);
    if (["/v1/native-login", "/v1/native-callback", "/v1/native-error"].includes(path))
      return nativeLogin(auth, managerAddress, request);
    if (path === "/v1/team-invitation" || path.startsWith("/v1/team-invitation/"))
      return teamInvitationWeb(auth, managerAddress, request, path);
    const response =
      (await projectDeletionServiceHttp(auth, request, path)) ??
      (await added(request, path)) ??
      (await deviceHttp(auth, managerAddress, request));
    if (response) return response;
    if (path === "/v1/sign-in-providers" && request.method === "GET") return json(signInProviders(auth));
    if (path === "/health") return json({ ok: true });
    if (path === "/v1/environment-access") return renewAccess(auth, request, log, report);
    return json({ error: "Not found" }, 404);
  };
  return (request: Request) =>
    handle(request).catch(() => {
      if (!request.signal.aborted) report("request_exception");
      return json({ error: "Account manager unavailable" }, 503);
    });
};
