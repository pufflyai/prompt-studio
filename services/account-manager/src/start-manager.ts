import { createServiceMonitoring, createServiceTelemetry, type ServiceFailure } from "pst-service-telemetry";
import type { ManagerAuthConfig } from "./auth-config";
import { addCloudRules, type CloudRules } from "./cloud-rules";
import { readCloudAccess } from "./database";
import { managedPackageObjectsFromEnvironment } from "./managed-package-objects";
import { createManagerAuthentication } from "./manager-authentication";
import { createManagerHandler } from "./manager-http";

const number = (name: string) => Number(process.env[name]);
const readSignInAllowlist = () => {
  if (process.env.ALLOWED_GOOGLE_SIGN_IN_EMAILS !== undefined)
    throw new Error("Migrate ALLOWED_GOOGLE_SIGN_IN_EMAILS to SIGN_IN_ALLOWLIST before starting Account Manager");
  if (process.env.SIGN_IN_ALLOWLIST === undefined) return undefined;
  try {
    return JSON.parse(process.env.SIGN_IN_ALLOWLIST);
  } catch {
    throw new Error("Invalid SIGN_IN_ALLOWLIST JSON");
  }
};

const readConfig = (): ManagerAuthConfig => ({
  databaseUrl: process.env.DATABASE_URL ?? "",
  databasePoolMax: process.env.DATABASE_POOL_MAX === undefined ? undefined : number("DATABASE_POOL_MAX"),
  origin: process.env.MANAGER_ORIGIN ?? "",
  audience: process.env.RELAY_AUDIENCE ?? "",
  directoryAccounts: process.env.WORKSPACE_USER_DIRECTORY_ACCOUNTS?.split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  previewServiceToken: process.env.WORKSPACES_PREVIEW_SERVICE_TOKEN,
  workspaceApiBaseUrl: process.env.WORKSPACES_API_BASE_URL || undefined,
  secret: process.env.BETTER_AUTH_SECRET ?? "",
  cloudAccess: readCloudAccess(process.env.CLOUD_ACCESS),
  projectDeletionRelayToken: process.env.PROJECT_DELETION_RELAY_TOKEN || undefined,
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  github: [
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
    "GITHUB_ORGANIZATION",
    "GITHUB_ORGANIZATION_ID",
    "GITHUB_USER_IDS",
  ].some((key) => process.env[key] !== undefined)
    ? {
        clientId: process.env.GITHUB_CLIENT_ID ?? "",
        clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
        organization: process.env.GITHUB_ORGANIZATION,
        organizationId: process.env.GITHUB_ORGANIZATION_ID,
        userIds: process.env.GITHUB_USER_IDS?.split(",").map((id) => id.trim()),
      }
    : undefined,
  signInAllowlist: readSignInAllowlist(),
  microsoft:
    process.env.MICROSOFT_CLIENT_ID || process.env.MICROSOFT_CLIENT_SECRET
      ? { clientId: process.env.MICROSOFT_CLIENT_ID ?? "", clientSecret: process.env.MICROSOFT_CLIENT_SECRET ?? "" }
      : undefined,
  sessionLifetimeSeconds: number("SESSION_LIFETIME_SECONDS"),
  sessionUpdateAgeSeconds: number("SESSION_UPDATE_AGE_SECONDS"),
  accessLifetimeSeconds: number("ACCESS_LIFETIME_SECONDS"),
});

export type ManagerAuthentication = ReturnType<typeof createManagerAuthentication>;

/** Something that a deployment runs together with the manager, such as payments. */
export interface ManagerExtension {
  rules: CloudRules;
  /** Answers its own requests, and returns null for all others. */
  http(request: Request, path: string): Promise<Response | null>;
  /** Starts its background work. Returns how to stop everything that it opened. */
  start(report: (code: ServiceFailure) => void): () => Promise<void>;
}

export const startManager = (extend?: (auth: ManagerAuthentication) => ManagerExtension) => {
  const telemetry = createServiceTelemetry(process.env, "manager");
  const auth = createManagerAuthentication(readConfig(), managedPackageObjectsFromEnvironment(process.env));
  const extension = extend?.(auth);
  if (extension) addCloudRules(extension.rules);
  const monitoring = createServiceMonitoring(process.env, "manager", async () => ({
    user_accounts: await auth.countPersonalAccounts(),
  }));
  const report = (code: ServiceFailure) => {
    telemetry.report(code);
    monitoring.failure(code);
  };
  const certificate = process.env.MANAGER_TLS_CERT;
  const key = process.env.MANAGER_TLS_KEY;
  const port = Number(process.env.MANAGER_PORT ?? "8443");
  if (!Number.isInteger(port) || port < 0 || port > 65535 || Boolean(certificate) !== Boolean(key))
    throw new Error("Invalid manager listener configuration");
  const handle = monitoring.wrap(
    createManagerHandler(auth, process.env.MANAGER_ORIGIN!, undefined, report, extension?.http),
  );
  const server = Bun.serve({
    hostname: process.env.MANAGER_HOST ?? "127.0.0.1",
    port,
    ...(certificate && key ? { tls: { cert: Bun.file(certificate), key: Bun.file(key) } } : {}),
    fetch(request, listener) {
      // Match the Workspaces listener while waiting for the authenticated preview redirect.
      if (request.method === "GET" && new URL(request.url).pathname.startsWith("/v1/preview/"))
        listener.timeout(request, 50);
      return handle(request);
    },
  });
  const stopExtension = extension?.start(report);
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      try {
        await server.stop();
        await stopExtension?.();
        await auth.close();
      } finally {
        telemetry.close();
        await monitoring.close();
        console.log(JSON.stringify({ event: "telemetry.delivery", service: "manager", ...telemetry.counts() }));
      }
    })());
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      void close().catch(() => {
        process.exitCode = 1;
      });
    });
  console.log(`Account manager listening on ${server.url.origin}`);
};
