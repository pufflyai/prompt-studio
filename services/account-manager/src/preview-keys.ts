import { timingSafeEqual } from "node:crypto";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { digestCredential } from "./credential";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { DeviceAccessDenied } from "./renewal-errors";
import { previewKeys } from "./schema";

export const requestPreviewKeyRevocation = (
  transaction: ManagerTransaction,
  scope: { accountId: string; deviceId?: string } | "all",
) =>
  transaction
    .update(previewKeys)
    .set({ revokeRequestedAt: sql`clock_timestamp()` })
    .where(
      and(
        scope === "all" ? undefined : eq(previewKeys.accountId, scope.accountId),
        scope === "all" || !scope.deviceId ? undefined : eq(previewKeys.deviceId, scope.deviceId),
        isNull(previewKeys.revokeRequestedAt),
      ),
    );

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("register"),
    grant: z.string().min(1).max(4096),
    principalId: z.uuid(),
    keyId: z.uuid(),
    expiresAt: z.iso.datetime(),
  }),
  z.object({ action: z.literal("poll") }),
  z.object({ action: z.literal("ack"), ids: z.array(z.uuid()).min(1).max(32) }),
]);

// Only the Workspaces service can supply controller IDs or acknowledge completed deletes.
export function previewKeyService(
  db: ManagerDatabase,
  secret: string | undefined,
  register: (grant: string, key: { principalId: string; keyId: string; expiresAt: Date }) => Promise<void>,
) {
  return async (token: string, request: Request) => {
    if (!secret || !timingSafeEqual(Buffer.from(digestCredential(token)), Buffer.from(digestCredential(secret))))
      throw new DeviceAccessDenied();
    const input = command.parse(await request.json());
    if (input.action === "register") {
      await register(input.grant, {
        principalId: input.principalId,
        keyId: input.keyId,
        expiresAt: new Date(input.expiresAt),
      });
      return { registered: true };
    }
    if (input.action === "ack") {
      await db
        .delete(previewKeys)
        .where(and(isNotNull(previewKeys.revokeRequestedAt), inArray(previewKeys.keyId, input.ids)));
      return { ok: true };
    }
    await db.delete(previewKeys).where(lte(previewKeys.expiresAt, sql`now()`));
    // Move attempted keys behind newer work so a failing delete cannot starve the queue.
    const batch = db
      .select({ id: previewKeys.keyId })
      .from(previewKeys)
      .where(and(isNotNull(previewKeys.revokeRequestedAt), gt(previewKeys.expiresAt, sql`now()`)))
      .orderBy(asc(previewKeys.revokeRequestedAt), asc(previewKeys.keyId))
      .limit(32)
      .for("update", { skipLocked: true });
    const keys = await db
      .update(previewKeys)
      .set({ revokeRequestedAt: sql`clock_timestamp()` })
      .where(inArray(previewKeys.keyId, batch))
      .returning({ keyId: previewKeys.keyId, principalId: previewKeys.principalId });
    return { keys };
  };
}
