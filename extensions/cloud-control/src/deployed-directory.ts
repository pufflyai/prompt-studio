import { defineCommand, defineView, l10n, packageAsset, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { localOnly } from "./relay/connection";

const pageParams = { cursor: params.text({ label: l10n("cloud-workspaces.monitoring-cursor", "Next page cursor") }) };
const stableVersion = /^\d+\.\d+\.\d+$/;
const catalogItem = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/),
  displayName: z.string(),
  description: z.string(),
  icon: z.string().nullish(),
  version: z.string().regex(stableVersion).optional(),
});
const catalogPage = z.object({ items: z.array(catalogItem).max(100), nextCursor: z.string().nullable() });
const releases = z.object({ versions: z.array(z.object({ version: z.string(), withdrawn: z.boolean() })) });

// Deployed registries predating the version field expose it on the release list.
async function legacyVersion(base: URL, signal: AbortSignal) {
  try {
    const response = await fetch(new URL("versions", base), { signal, redirect: "error" });
    if (!response.ok) return;
    return releases
      .parse(await response.json())
      .versions.filter((row) => !row.withdrawn && stableVersion.test(row.version))
      .map((row) => row.version)
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0];
  } catch {
    return;
  }
}

async function catalogRows(items: z.infer<typeof catalogItem>[], url: URL, signal: AbortSignal) {
  const rows = items.map(({ id, icon, version, ...fields }) => {
    const base = new URL(`${id.replace(".", "/")}/`, url);
    const packaged = icon?.match(/^\.\/api\/([a-z0-9-]+)\/([a-z0-9-]+)\/(\d+\.\d+\.\d+)\/icon$/);
    const asset =
      packaged && `${packaged[1]}.${packaged[2]}` === id && (!version || version === packaged[3])
        ? packaged[3]
        : undefined;
    const named = icon && /^[a-zA-Z0-9-]+$/.test(icon) ? icon : null;
    return { ...fields, id, version: version ?? asset, icon: asset ? new URL(`${asset}/icon`, base).href : named };
  });
  const pending = rows.filter((row) => !row.version);
  await Promise.all(
    Array.from({ length: Math.min(4, pending.length) }, async () => {
      while (pending.length && !signal.aborted) {
        const row = pending.shift()!;
        row.version = await legacyVersion(new URL(`${row.id.replace(".", "/")}/`, url), signal);
      }
    }),
  );
  return rows;
}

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
    const items = await catalogRows(page.items, url, signal);
    ctx.signal.throwIfAborted();
    if ((await selectedManager()) !== managerOrigin) throw new Error("The Cloud deployment changed. Refresh PSX.");
    return { items, nextCursor: page.nextCursor };
  },
});

const usersPage = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        email: z.string().nullable(),
        avatarUrl: z
          .string()
          .max(2048)
          .regex(/^https:\/\/lh[0-9]\.googleusercontent\.com\/[a-zA-Z0-9_=/.-]+$/)
          .nullish()
          .catch(null),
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
