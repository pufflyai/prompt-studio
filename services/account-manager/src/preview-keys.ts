import { timingSafeEqual } from "node:crypto";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { digestCredential } from "./credential";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { accounts, previewKeys, previewResets } from "./schema";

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

export async function resetPreviewAccess(transaction: ManagerTransaction) {
  await requestPreviewKeyRevocation(transaction, "all");
  await transaction.execute(sql`INSERT INTO ${previewResets} ("accountId","cutoff")
    SELECT id,statement_timestamp() FROM ${accounts} WHERE "ownerIssuer" IS NOT NULL`);
}

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("register"),
    grant: z.string().min(1).max(4096),
    principalId: z.uuid(),
    keyId: z.uuid(),
    expiresAt: z.iso.datetime(),
  }),
  z.object({ action: z.literal("resets") }),
  z.object({ action: z.literal("reset-complete"), ids: z.array(z.uuid()).min(1).max(32) }),
  z.object({ action: z.literal("poll"), retry: z.boolean() }),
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
      return null;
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
    if (input.action === "reset-complete") {
      await db.delete(previewResets).where(inArray(previewResets.id, input.ids));
      return { ok: true };
    }
    if (input.action === "resets") {
      const due = db
        .select({ id: previewResets.id })
        .from(previewResets)
        .where(lte(previewResets.nextAttempt, sql`now()`))
        .orderBy(asc(previewResets.nextAttempt))
        .limit(32)
        .for("update", { skipLocked: true });
      const resets = await db
        .update(previewResets)
        .set({ nextAttempt: sql`clock_timestamp()+interval '3 seconds'` })
        .where(inArray(previewResets.id, due))
        .returning({ id: previewResets.id, accountId: previewResets.accountId, cutoff: previewResets.cutoff });
      return { resets };
    }
    if (!input.retry) await db.delete(previewKeys).where(lte(previewKeys.expiresAt, sql`now()`));
    // Lease attempted keys to the retry worker. A lost response or worker restart leaves them recoverable.
    const batch = db
      .select({ id: previewKeys.keyId })
      .from(previewKeys)
      .where(
        and(
          isNotNull(previewKeys.revokeRequestedAt),
          gt(previewKeys.expiresAt, sql`now()`),
          input.retry ? lte(previewKeys.retryAt, sql`now()`) : isNull(previewKeys.retryAt),
        ),
      )
      .orderBy(asc(previewKeys.retryAt), asc(previewKeys.revokeRequestedAt), asc(previewKeys.keyId))
      .limit(input.retry ? 8 : 32)
      .for("update", { skipLocked: true });
    const keys = await db
      .update(previewKeys)
      .set({ retryAt: sql`clock_timestamp() + interval '1 second'` })
      .where(inArray(previewKeys.keyId, batch))
      .returning({ keyId: previewKeys.keyId, principalId: previewKeys.principalId });
    return { keys };
  };
}
