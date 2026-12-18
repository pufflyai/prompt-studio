import { defineConnection, type ExtensionContextBase, l10n } from "@pstdio/sdk/extensions";

export const github = defineConnection({
  id: "github",
  label: l10n("connection.github", "GitHub"),
  transport: "http",
  auth: {
    type: "oauth",
    flow: "device",
    setupUrl: "https://github.com/apps/prompt-studio-connect/installations/new",
    baseUrl: "https://api.github.com",
    authorizationEndpoint: "https://github.com/login/device/code",
    tokenEndpoint: "https://github.com/login/oauth/access_token",
    clientId: "Iv23liJNC7SByQh7z9I2",
  },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/repos", "/graphql"],
});
export type ReaderContext = Pick<ExtensionContextBase, "connections" | "process" | "projectId">;
export const githubGrant = async (ctx: ReaderContext) => {
  const status = await ctx.connections.oauthStatus(github.id);
  if (status.status === "disconnected") return;
  if (status.status !== "connected") throw new Error("Finish connecting GitHub in extension settings.");
  return status.grantId;
};
export const assertGrant = async (ctx: ReaderContext, grant: string | undefined) => {
  if ((await githubGrant(ctx)) !== grant) throw new Error("The GitHub connection changed. Try again.");
};

// Enterprise reads use the configured CLI and can outlive a GitHub.com sign-in.
// Recheck the grant once both groups settle, just before returning the combined page.
export const readAcrossHosts = async <Item, Result>(
  ctx: ReaderContext,
  items: Item[],
  idOf: (item: Item) => string,
  read: (items: Item[], grant?: string) => Promise<Result>,
) => {
  const local: Item[] = [],
    enterprise: Item[] = [];
  for (const item of items) {
    const id = idOf(item);
    if (typeof id === "string" && id.startsWith("https://github.com/")) local.push(item);
    else enterprise.push(item);
  }
  const other = read(enterprise);
  if (!local.length) return { other: await other };
  const primary = async () => {
    const grant = await githubGrant(ctx);
    return { grant, value: await read(local, grant) };
  };
  const [github, result] = await Promise.all([primary().catch(() => null), other]);
  if (github) {
    try {
      await assertGrant(ctx, github.grant);
      return { github: github.value, other: result };
    } catch {
      // Still return independent Enterprise results after an account switch.
    }
  }
  return { other: result };
};
