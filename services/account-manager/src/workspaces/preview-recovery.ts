import { z } from "zod";
import { type ControllerOptions, workspacePrincipalName } from "./controller";

const inventory = z.object({ items: z.array(z.object({ id: z.uuid(), name: z.string() })) });
const page = z.object({
  next_cursor: z.uuid().nullable(),
  items: z.array(
    z.object({
      id: z.uuid(),
      scopes: z.array(z.string()),
      created_at: z.iso.datetime(),
      expires_at: z.iso.datetime().nullable(),
      revoked_at: z.iso.datetime().nullable(),
    }),
  ),
});
const resets = z.object({
  resets: z.array(z.object({ id: z.uuid(), accountId: z.string(), cutoff: z.iso.datetime() })).max(32),
});

// Never accept controller IDs from a backup. Discover only this issuer's preview-only keys.
export async function recoverPreviews(
  options: ControllerOptions,
  request: typeof fetch,
  command: (body: unknown) => Promise<unknown>,
  revoke: (principalId: string, keyId: string) => Promise<void>,
) {
  const batch = resets.parse(await command({ action: "resets" })).resets;
  if (!batch.length) return 0;
  async function get(path: string) {
    const response = await request(new URL(path, options.origin), {
      headers: { authorization: `Bearer ${options.operatorToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Controller key inventory unavailable");
    }
    return response.json();
  }
  const principals = inventory.parse(await get("/v1/principals")).items;
  const completed = await Promise.allSettled(
    batch.map(async ({ id, accountId, cutoff }) => {
      const principal = principals.find((item) => item.name === workspacePrincipalName(options.issuer, accountId));
      if (!principal) return id;
      let cursor: string | null = null;
      do {
        const data = page.parse(
          await get(`/v1/principals/${principal.id}/keys?limit=100${cursor ? `&cursor=${cursor}` : ""}`),
        );
        for (const key of data.items) {
          if (
            key.scopes.length !== 1 ||
            key.scopes[0] !== "previews:open" ||
            key.revoked_at ||
            Date.parse(key.created_at) > Date.parse(cutoff)
          )
            continue;
          if (!key.expires_at || Date.parse(key.expires_at) > Date.now()) await revoke(principal.id, key.id);
        }
        cursor = data.next_cursor;
      } while (cursor);
      return id;
    }),
  );
  const ids = completed.flatMap((item) => (item.status === "fulfilled" ? [item.value] : []));
  if (ids.length) await command({ action: "reset-complete", ids });
  if (ids.length !== batch.length) console.warn("Cloud preview recovery incomplete. Retrying pending accounts.");
  return batch.length;
}
