import {
  identitySchema,
  managedExtensionHostHeader,
  managedExtensionHostVersion,
  startProjectDeletionSchema,
  teamInviteLinkInputSchema,
  teamInviteRecipientSchema,
  teamInviteSecretSchema,
  teamOwnershipAnswerSchema,
  teamOwnershipOfferInputSchema,
  teamProjectGrantSchema,
} from "pst-sync-contracts";
import { z } from "zod";
import { AccountFeatureDenied } from "./account-features";
import type { createManagerAuthentication } from "./manager-authentication";
import { ProjectRefused } from "./project-deletion";
import { DeviceAccessDenied } from "./renewal-errors";
import { ManagedPackageError } from "./team-managed-extensions";
import { teamManagedHttp } from "./team-managed-http";
import { TeamMembershipDenied } from "./teams";

type Authentication = ReturnType<typeof createManagerAuthentication>;
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "cache-control": "no-store" } });
export const readBearer = (request: Request) =>
  /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(request.headers.get("authorization") ?? "")?.[1];

const bearer = (request: Request) => {
  const token = readBearer(request);
  if (!token) throw new DeviceAccessDenied();
  return token;
};
const ok = async (action: Promise<unknown>) => {
  await action;
  return json({ ok: true });
};

const deletionRoute = async (auth: Authentication, request: Request, path: string, accountId?: string) => {
  const { method } = request;
  if (path === "/v1/account" && method === "GET") {
    const account = await auth.devices.account(bearer(request), accountId);
    return json({ ...account, projectDeletion: auth.projectDeletions.enabled });
  }
  if (path === "/v1/project-deletions" && method === "GET")
    return json(await auth.devices.outstandingProjectDeletions(bearer(request), accountId));
  const deletion = /^\/v1\/workbenches\/([^/]+)\/deletion$/.exec(path);
  if (!deletion || (method !== "GET" && method !== "POST")) return null;
  const token = bearer(request);
  let id: string;
  try {
    id = decodeURIComponent(deletion[1]);
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  if (id.includes("\0")) return json({ error: "Invalid request" }, 400);
  if (method === "GET") {
    const found = await auth.devices.projectDeletion(token, id, accountId);
    return found ? json(found) : json({ error: "Unknown project deletion" }, 404);
  }
  startProjectDeletionSchema.parse(await request.json());
  if (!auth.projectDeletions.enabled) return json({ error: "Cloud project deletion unavailable" }, 503);
  const started = await auth.devices.startProjectDeletion(token, id, accountId);
  if (!started) return json({ error: "Unknown workbench" }, 404);
  return json(started, started.state === "completed" ? 200 : 202);
};

const workbenchRoute = async (
  { devices, projectDeletions }: Authentication,
  request: Request,
  path: string,
  accountId?: string,
) => {
  const { method } = request;
  const keys = /^\/v1\/workbenches\/([^/]+)\/keys$/.exec(path);
  if (keys && method === "GET") {
    const grantId = new URL(request.url).searchParams.get("grantId") ?? undefined;
    const found = await devices.keys(
      bearer(request),
      decodeURIComponent(keys[1]),
      accountId,
      grantId,
      request.headers.get(managedExtensionHostHeader) === managedExtensionHostVersion,
    );
    return found ? json(found) : json({ error: "Unknown workbench" }, 404);
  }
  const move = /^\/v1\/workbenches\/([^/]+)\/move$/.exec(path);
  if (move && method === "POST") {
    const id = decodeURIComponent(move[1]);
    const moved = await devices.moveWorkbench(bearer(request), id, accountId, projectDeletions.enabled);
    return json(moved, moved.state === "moved" ? 200 : 202);
  }
  const workbench = /^\/v1\/workbenches\/([^/]+?)(\/remove)?$/.exec(path);
  if (workbench && method === "POST") {
    const id = decodeURIComponent(workbench[1]);
    const token = bearer(request);
    if (workbench[2]) return ok(devices.removeWorkbench(token, id, accountId));
    const grantSelf =
      accountId && request.body
        ? z.strictObject({ grantSelf: z.boolean().optional() }).parse(await request.json()).grantSelf
        : undefined;
    return ok(devices.addWorkbench(token, id, accountId, grantSelf));
  }
  return null;
};

const signingKeyRoute = async (devices: Authentication["devices"], request: Request, path: string) => {
  const { method } = request;
  if (path === "/v1/devices/signing-key" && method === "POST") {
    const body = z.strictObject({ publicKey: z.unknown() }).parse(await request.json());
    return ok(devices.registerSigningKey(bearer(request), body.publicKey));
  }
  const signingKey = /^\/v1\/devices\/([^/]+)\/signing-key$/.exec(path);
  if (signingKey && method === "GET") {
    const found = await devices.signingKey(bearer(request), decodeURIComponent(signingKey[1]));
    return found ? json(found) : json({ error: "Unknown device signing key" }, 404);
  }
  return null;
};

const teamRoute = async (devices: Authentication["devices"], request: Request) => {
  const { method } = request;
  if (method === "GET") return json(await devices.teams(bearer(request)));
  if (method === "POST") {
    const token = bearer(request);
    const { name, membersOpenAllProjects } = z
      .strictObject({ name: z.string(), membersOpenAllProjects: z.boolean().optional() })
      .parse(await request.json());
    return json(await devices.createTeam(token, name, membersOpenAllProjects), 201);
  }
  return null;
};

const teamInviteCodeRoute = async (devices: Authentication["devices"], request: Request, path: string) => {
  const match = /^\/v1\/teams\/([^/]+)\/invite-codes$/.exec(path);
  if (!match) return null;
  const token = bearer(request);
  const id = decodeURIComponent(match[1]);
  if (request.method === "GET") return json(await devices.inviteCodes(token, id));
  if (request.method !== "POST") return null;
  z.strictObject({}).parse(await request.json());
  return json(await devices.inviteCode(token, id), 201);
};

const teamInviteLinkRoute = async (
  devices: Authentication["devices"],
  address: string,
  request: Request,
  path: string,
) => {
  const match = /^\/v1\/teams\/([^/]+)\/invite-links$/.exec(path);
  if (!match || request.method !== "POST") return null;
  const token = bearer(request);
  const input = teamInviteLinkInputSchema.parse(await request.json());
  const { secret, ...link } = await devices.inviteLink(token, decodeURIComponent(match[1]), input);
  return json({ ...link, url: `${address}/v1/team-invitation#${secret}` }, 201);
};

const createInvitation = async (auth: Authentication, address: string, request: Request, id: string, token: string) => {
  const { devices } = auth;
  const recipient = teamInviteRecipientSchema.parse(await request.json());
  if (recipient.email && !auth.supportsSignIn("google"))
    return json({ error: "Email invitations require Google sign-in. Use a desktop invite code." }, 409);
  if (recipient.microsoft && !auth.supportsSignIn("microsoft"))
    return json({ error: "Microsoft sign-in is unavailable" }, 409);
  const { secret, ...invitation } = await devices.invite(token, id, recipient);
  return json({ ...invitation, url: `${address}/v1/team-invitation#${secret}` }, 201);
};

const teamMembershipRoute = async (auth: Authentication, address: string, request: Request, path: string) => {
  const { devices } = auth;
  const operation = /^\/v1\/teams\/([^/]+)\/(invitations|members|leave)(?:\/([^/]+)\/(cancel|remove))?$/.exec(path);
  if (!operation) return null;
  const token = bearer(request);
  const [, encodedId, section, encodedTarget, action] = operation;
  const id = decodeURIComponent(encodedId);
  const target = encodedTarget && decodeURIComponent(encodedTarget);
  if (request.method === "GET" && !target) {
    if (section === "members") return json(await devices.members(token, id));
    if (section === "invitations") return json(await devices.invitations(token, id));
  }
  if (request.method !== "POST") return null;
  if (section === "invitations" && !target) {
    return createInvitation(auth, address, request, id, token);
  }
  if (section === "invitations" && target && action === "cancel")
    return ok(devices.cancelInvitation(token, id, target));
  if (section === "members" && target && action === "remove") return ok(devices.removeMember(token, id, target));
  return section === "leave" && !target ? ok(devices.leave(token, id)) : null;
};

const teamProjectAccessRoute = async (devices: Authentication["devices"], request: Request, path: string) => {
  const operation = /^\/v1\/teams\/([^/]+)\/projects(?:\/([^/]+)\/access)?$/.exec(path);
  if (!operation) return null;
  const token = bearer(request);
  const teamId = decodeURIComponent(operation[1]);
  if (request.method === "GET" && !operation[2]) return json(await devices.projectAccess(token, teamId));
  if (request.method !== "POST" || !operation[2]) return null;
  const { userId, granted } = teamProjectGrantSchema.parse(await request.json());
  const updated = await devices.updateProjectAccess(token, teamId, decodeURIComponent(operation[2]), userId, granted);
  return updated ? json({ ok: true }) : json({ error: "Unknown workbench" }, 404);
};

const teamOwnershipRoute = async (devices: Authentication["devices"], request: Request, path: string) => {
  const operation = /^\/v1\/teams\/([^/]+)\/ownership(?:\/([^/]+))?$/.exec(path);
  if (!operation) return null;
  const token = bearer(request);
  const teamId = decodeURIComponent(operation[1]);
  if (request.method === "GET" && !operation[2]) return json(await devices.ownershipOffer(token, teamId));
  if (request.method !== "POST") return null;
  if (operation[2]) {
    const { decision } = teamOwnershipAnswerSchema.parse(await request.json());
    return ok(devices.finishOwnership(token, teamId, decodeURIComponent(operation[2]), decision));
  }
  const { recipientUserId } = teamOwnershipOfferInputSchema.parse(await request.json());
  return json(await devices.offerOwnership(token, teamId, recipientUserId), 201);
};

const teamInvitationRoute = async (devices: Authentication["devices"], request: Request, path: string) => {
  const operation = /^\/v1\/team-invitations\/(inspect|accept)$/.exec(path);
  if (!operation || request.method !== "POST") return null;
  const token = bearer(request);
  const { secret } = z.strictObject({ secret: teamInviteSecretSchema }).parse(await request.json());
  return json(
    await (operation[1] === "inspect"
      ? devices.inspectInvitation(token, secret)
      : devices.acceptInvitation(token, secret)),
  );
};

const route = async (auth: Authentication, origin: string, request: Request, path: string, accountId?: string) => {
  const { method } = request;
  if (path === "/v1/device-login" && method === "POST") {
    // The provider session may be a browser cookie, so only the manager's own origin can log a device in.
    if (request.headers.get("origin") !== origin) return json({ error: "Origin denied" }, 403);
    return json(await auth.loginDevice(request.headers, await request.json()), 201);
  }
  const devices = auth.devices;
  if (path === "/v1/publisher-identity" && method === "POST")
    return json(await auth.publisherIdentity(bearer(request)));
  const signingKey = await signingKeyRoute(devices, request, path);
  if (signingKey) return signingKey;
  if (path === "/v1/devices/presence" && method === "POST") return ok(devices.heartbeat(bearer(request)));
  if (path === "/v1/devices" && method === "GET") return json(await devices.devices(bearer(request)));
  if (path === "/v1/workbenches" && method === "GET")
    return json(await devices.workbenches(bearer(request), accountId));
  const device = /^\/v1\/devices\/([^/]+)\/(rename|remove)$/.exec(path);
  if (device && method === "POST") {
    const id = decodeURIComponent(device[1]);
    if (device[2] === "remove") return ok(devices.remove(bearer(request), id));
    const { name } = (await request.json()) as { name?: unknown };
    if (!(await devices.rename(bearer(request), id, name))) return json({ error: "Unknown device" }, 404);
    return json({ ok: true });
  }
  return path.startsWith("/v1/workbenches/") ? workbenchRoute(auth, request, path, accountId) : null;
};

const workspaceAccessRoute = (auth: Authentication, request: Request, path: string) => {
  const match = /^\/v1\/devices\/([^/]+)\/workspace-access$/.exec(path);
  const check = path === "/v1/workspace-access/check";
  const users = path === "/v1/workspace-access/users";
  const previews = path === "/v1/workspace-access/preview-keys";
  if (!match && !check && !users && !previews) return null;
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const access = auth.workspaceAccess;
  if (!access) return json({ error: "Cloud Workspaces unavailable" }, 404);
  const token = bearer(request);
  if (previews)
    return access
      .previewKeys(token, request)
      .then((body) => (body ? json(body) : json({ error: "Preview service access required" }, 403)));
  if (users)
    return access.check(token).then(async ({ accountId }) => {
      const cursor = z
        .string()
        .max(512)
        .parse(new URL(request.url).searchParams.get("cursor") ?? "");
      const page = await auth.readDirectory(accountId, cursor);
      return page ? json(page) : json({ error: "User directory access required" }, 403);
    });
  return match
    ? access.issue(token, identitySchema.parse(decodeURIComponent(match[1]))).then((body) => json(body))
    : access.check(token, true).then((body) => json(body));
};

export const deviceHttp = async (auth: Authentication, address: string, request: Request) => {
  const { pathname: path, searchParams } = new URL(request.url);
  const accountId = searchParams.get("accountId") ?? undefined;
  if (
    ![
      "/v1/device-login",
      "/v1/account",
      "/v1/project-deletions",
      "/v1/publisher-identity",
      "/v1/workspace-access/check",
      "/v1/workspace-access/preview-keys",
      "/v1/workspace-access/users",
    ].includes(path) &&
    !/^\/v1\/(devices|workbenches|teams|team-invitations)(\/|$)/.test(path)
  )
    return null;
  try {
    return (
      (path === "/v1/teams" ? await teamRoute(auth.devices, request) : null) ??
      (await teamManagedHttp(auth, request, path)) ??
      (await teamInviteCodeRoute(auth.devices, request, path)) ??
      (await teamInviteLinkRoute(auth.devices, address, request, path)) ??
      (await teamMembershipRoute(auth, address, request, path)) ??
      (await teamInvitationRoute(auth.devices, request, path)) ??
      (await teamProjectAccessRoute(auth.devices, request, path)) ??
      (await teamOwnershipRoute(auth.devices, request, path)) ??
      (await deletionRoute(auth, request, path, accountId)) ??
      (await workspaceAccessRoute(auth, request, path)) ??
      (await route(auth, new URL(address).origin, request, path, accountId)) ??
      json({ error: "Method not allowed" }, 405)
    );
  } catch (error) {
    if (error instanceof ManagedPackageError) return json({ error: error.message }, error.status);
    if (error instanceof ProjectRefused) return json({ error: error.message }, error.status);
    if (error instanceof TeamMembershipDenied) return json({ error: error.message }, error.status);
    if (error instanceof AccountFeatureDenied) return json({ error: error.message }, 403);
    if (error instanceof z.ZodError || error instanceof SyntaxError || error instanceof URIError)
      return json({ error: "Invalid request" }, 400);
    if (error instanceof DeviceAccessDenied) return json({ error: "Authentication unavailable" }, 401);
    throw error;
  }
};
