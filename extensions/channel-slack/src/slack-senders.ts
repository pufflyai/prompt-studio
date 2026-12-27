import type { WebClient } from "@slack/web-api";

const displayName = (value: unknown) => {
  if (typeof value !== "string") return;
  const line = value.replace(/[\p{C}\s]+/gu, " ").trim();
  return [...line].slice(0, 80).join("").trimEnd() || undefined;
};

// Each gateway serves one verified workspace. Share in-flight lookups, including
// failures, but let a missing permission or a changed profile recover.
export const slackSenders = (client: WebClient) => {
  const cache = new Map<string, { expires: number; lookup: Promise<string | undefined> }>();
  const resolve = (id: string) => {
    const cached = cache.get(id);
    if (cached && cached.expires > Date.now()) return cached.lookup;
    cache.delete(id);
    if (cache.size >= 500) cache.delete(cache.keys().next().value!);
    const lookup = client.users
      .info({ user: id })
      .then(({ user }) => (user?.id === id ? displayName(user.profile?.display_name) : undefined))
      .catch(() => undefined);
    const entry = { expires: Date.now() + 60_000, lookup };
    cache.set(id, entry);
    void lookup.then((name) => {
      if (name) entry.expires = Date.now() + 15 * 60_000;
    });
    return lookup;
  };
  return (id: string) => {
    // Preserve the gateway's 2.5s persistence window within Slack's 3s acknowledgement deadline.
    return Promise.race([resolve(id), Bun.sleep(350).then(() => undefined)]);
  };
};
