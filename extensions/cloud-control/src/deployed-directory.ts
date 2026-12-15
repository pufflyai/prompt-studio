import { defineCommand, defineView, l10n, packageAsset, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { localOnly } from "./relay/connection";

const pageParams = { cursor: params.text({ label: l10n("cloud-workspaces.monitoring-cursor", "Next page cursor") }) };
const catalogPage = z.object({
  items: z.array(z.object({ id: z.string(), displayName: z.string(), description: z.string() })).max(100),
  nextCursor: z.string().nullable(),
});

export const listExtensions = defineCommand({
  id: "deployed.psx-list",
  title: l10n("cloud-workspaces.psx-list", "List PSX extensions"),
  cli: true,
  params: pageParams,
  async run(ctx, { cursor }) {
    const selectedManager = async () => {
      const { activeManagerOrigin, managerOrigin } = await ctx.account.deployment();
      return activeManagerOrigin ?? managerOrigin;
    };
    const managerOrigin = await selectedManager();
    const url = new URL("/psx/api/catalog?limit=100", managerOrigin);
    if (cursor) url.searchParams.set("cursor", cursor);
    const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]);
    const response = await fetch(url, { signal, redirect: "error" });
    if (!response.ok) throw new Error("PSX is unavailable on the selected deployment.");
    const page = catalogPage.parse(await response.json());
    if (page.nextCursor && page.nextCursor === cursor) throw new Error("Invalid PSX page cursor.");
    if ((await selectedManager()) !== managerOrigin) throw new Error("The Cloud deployment changed. Refresh PSX.");
    return page;
  },
});

const usersPage = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        email: z.string().nullable(),
        provider: z.string(),
        state: z.enum(["active", "disabled"]),
        createdAt: z.string().nullable(),
        lastSeenAt: z.string().nullable(),
      }),
    )
    .max(50),
  nextCursor: z.string().nullable(),
});

export const listUsers = defineCommand({
  id: "deployed.users-list",
  title: l10n("cloud-workspaces.users-list", "List Cloud users"),
  cli: true,
  params: pageParams,
  async run(ctx, { cursor }) {
    await localOnly(ctx);
    const session = await ctx.account.workspaceSession();
    if (!session) throw new Error("Sign in to the selected Cloud deployment to view users.");
    const path = `/v1/workspaces/monitoring/users${cursor ? `?${new URLSearchParams({ cursor })}` : ""}`;
    const result = await ctx.account.workspaceRequest({ expected: session, method: "GET", path });
    ctx.signal.throwIfAborted();
    const current = await ctx.account.workspaceSession();
    if (
      !current ||
      current.generation !== session.generation ||
      current.managerOrigin !== session.managerOrigin ||
      current.deviceId !== session.deviceId ||
      current.accountId !== session.accountId
    )
      throw new Error("The Cloud sign-in changed. Refresh Users.");
    if (result.status === 403)
      throw new Error("User directory access is restricted to authorized deployment operators.");
    if (result.status !== 200) throw new Error("The user directory is unavailable on this deployment.");
    return usersPage.parse(result.body);
  },
});
export const psxTitle = l10n("cloud-workspaces.psx-title", "PSX extensions");
export const usersTitle = l10n("cloud-workspaces.users-title", "Users");
export const psxView = defineView({
  id: "deployed-psx",
  title: psxTitle,
  icon: "package",
  body: {
    kind: "webview",
    entry: packageAsset("./deployed-psx.tsx", import.meta.url),
    capabilities: ["commands.query"],
  },
});
export const usersView = defineView({
  id: "deployed-users",
  title: usersTitle,
  icon: "users",
  body: {
    kind: "webview",
    entry: packageAsset("./deployed-users.tsx", import.meta.url),
    capabilities: ["commands.query"],
  },
});
