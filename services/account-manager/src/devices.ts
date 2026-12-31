import { and, asc, eq, isNotNull, isNull, not, or, sql } from "drizzle-orm";
import { devicePresenceLeaseMs } from "pst-sync-contracts";
import { relayEnabled } from "./account-features";
import type { DeviceInput, DeviceRegistrationInput, WorkbenchInput } from "./contracts";
import { createCredential, digestCredential } from "./credential";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { requestPreviewKeyRevocation } from "./preview-keys";
import {
  assertNoProjectArriving,
  assertProjectCanSync,
  assertProjectNotMoved,
  assertProjectNotMoving,
  cancelProjectMove,
} from "./project-deletion";
import { DeviceAccessDenied } from "./renewal-errors";
import { accounts, devices, projectMembers, projectMoves, spaceKeys, teams, workbenches } from "./schema";
import { rotatePersonalAccountKeys, rotateProjectSharedKeys, rotateTeamKeysForRemovedDevice } from "./space-keys";
import { canUseTeamProject } from "./teams";
import { lockAccount } from "./transactions";

type Reader = Pick<ManagerDatabase, "select">;

// Logging in again replaces the device's credential and undoes an earlier removal. The device keeps its name.
export const registerDeviceInTransaction = async (transaction: ManagerTransaction, input: DeviceRegistrationInput) => {
  const [account] = await transaction
    .select({ state: accounts.state })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), isNotNull(accounts.ownerIssuer)));
  if (account?.state !== "active") throw new DeviceAccessDenied();
  const token = createCredential();
  const digest = digestCredential(token);
  await transaction
    .insert(devices)
    .values({ accountId: input.accountId, id: input.deviceId, name: input.name, platform: input.platform, digest })
    .onConflictDoUpdate({
      target: [devices.accountId, devices.id],
      set: { platform: input.platform, digest, signingKey: null, removedAt: null, lastSeenAt: sql`clock_timestamp()` },
    });
  return { accountId: input.accountId, deviceId: input.deviceId, token };
};

export const listDevices = async (db: Reader, accountId: string) => {
  const rows = await db
    .select({
      id: devices.id,
      name: devices.name,
      platform: devices.platform,
      createdAt: devices.createdAt,
      lastSeenAt: devices.lastSeenAt,
      online: sql<boolean>`${devices.lastSeenAt} > clock_timestamp() - ${devicePresenceLeaseMs} * interval '1 millisecond'`,
    })
    .from(devices)
    .where(and(eq(devices.accountId, accountId), isNull(devices.removedAt)))
    .orderBy(asc(devices.createdAt), asc(devices.id));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
  }));
};

export const heartbeatDeviceInTransaction = (transaction: ManagerTransaction, input: DeviceInput) =>
  transaction.update(devices).set({ lastSeenAt: sql`clock_timestamp()` }).where(activeDevice(input));

const activeDevice = (input: DeviceInput) =>
  and(eq(devices.accountId, input.accountId), eq(devices.id, input.deviceId), isNull(devices.removedAt));

export const renameDeviceInTransaction = async (transaction: ManagerTransaction, input: DeviceInput, name: string) => {
  const renamed = await transaction
    .update(devices)
    .set({ name })
    .where(activeDevice(input))
    .returning({ id: devices.id });
  return renamed.length > 0;
};

export const removeDeviceInTransaction = async (transaction: ManagerTransaction, input: DeviceInput) => {
  const removed = await transaction
    .update(devices)
    .set({ removedAt: sql`clock_timestamp()`, signingKey: null })
    .where(activeDevice(input))
    .returning({ id: devices.id });
  if (removed.length) {
    await requestPreviewKeyRevocation(transaction, input);
    await rotateRemovedDeviceKeys(transaction, input.accountId);
  }
};

export const rotateRemovedDeviceKeys = async (transaction: ManagerTransaction, userId: string) => {
  await rotatePersonalAccountKeys(transaction, userId);
  const keyAccounts = await transaction
    .selectDistinct({ accountId: spaceKeys.accountId })
    .from(spaceKeys)
    // Another person's account can hold keys from a project that left a team. Those rotate when it enters a team again.
    .innerJoin(teams, eq(teams.accountId, spaceKeys.accountId))
    .where(eq(spaceKeys.ownerId, userId))
    .union(
      transaction
        .select({ accountId: projectMembers.accountId })
        .from(projectMembers)
        .where(eq(projectMembers.userId, userId)),
    )
    .orderBy(({ accountId }) => asc(accountId));
  for (const { accountId } of keyAccounts) {
    await lockAccount(transaction, accountId);
    await rotateTeamKeysForRemovedDevice(transaction, accountId, userId);
  }
};

const teamGrantFor = (userId: string | typeof devices.accountId) =>
  and(
    eq(projectMembers.accountId, workbenches.accountId),
    eq(projectMembers.workbenchId, workbenches.id),
    eq(projectMembers.userId, userId),
  );

/** Projects that would sync if the account had Cloud access. An app shows them as paused and not as local. */
export const listPausedProjects = async (db: Reader, accountId: string, userId: string) => {
  const rows = await db
    .select({ id: workbenches.id })
    .from(workbenches)
    .where(
      and(
        eq(workbenches.accountId, accountId),
        not(relayEnabled(db, accountId)),
        userId === accountId ? undefined : canUseTeamProject(db, accountId, workbenches.id, userId),
      ),
    )
    .orderBy(asc(workbenches.id));
  return rows.map(({ id }) => id);
};

export const listWorkbenches = async (db: Reader, accountId: string, userId = accountId) => {
  const rows = await db
    .select({ workbenchId: workbenches.id, grantId: projectMembers.grantId })
    .from(workbenches)
    .leftJoin(projectMembers, teamGrantFor(userId))
    .where(
      and(
        eq(workbenches.accountId, accountId),
        relayEnabled(db, accountId),
        userId === accountId ? undefined : canUseTeamProject(db, accountId, workbenches.id, userId),
      ),
    )
    .orderBy(asc(workbenches.id));
  const moves = await db
    .select({ workbenchId: projectMoves.workbenchId, from: projectMoves.fromAccountId })
    .from(projectMoves)
    .where(and(eq(projectMoves.toAccountId, accountId), eq(projectMoves.state, "finished")))
    .orderBy(asc(projectMoves.fromAccountId));
  const movedFrom = new Map<string, string[]>();
  for (const { workbenchId, from } of moves) movedFrom.set(workbenchId, [...(movedFrom.get(workbenchId) ?? []), from]);
  return rows.map(({ workbenchId, grantId }) => ({
    workbenchId,
    ...(grantId && { grantId }),
    ...(movedFrom.has(workbenchId) && { movedFrom: movedFrom.get(workbenchId) }),
  }));
};

export const addWorkbenchInTransaction = async (transaction: ManagerTransaction, input: WorkbenchInput) => {
  await assertProjectCanSync(transaction, input);
  await assertProjectNotMoved(transaction, input);
  await assertNoProjectArriving(transaction, input);
  return transaction
    .insert(workbenches)
    .values({ accountId: input.accountId, id: input.workbenchId })
    .onConflictDoNothing()
    .returning({ id: workbenches.id });
};

export const removeWorkbenchInTransaction = async (transaction: ManagerTransaction, input: WorkbenchInput) => {
  await assertProjectNotMoving(transaction, input);
  const [removed] = await transaction
    .delete(workbenches)
    .where(and(eq(workbenches.accountId, input.accountId), eq(workbenches.id, input.workbenchId)))
    .returning({ id: workbenches.id });
  await cancelProjectMove(transaction, input);
  if (!removed) return;
  const [team] = await transaction
    .select({ id: teams.accountId })
    .from(teams)
    .where(eq(teams.accountId, input.accountId));
  if (team) await rotateProjectSharedKeys(transaction, input.accountId, [input.workbenchId]);
};

export const findDeviceAccess = async (db: Reader, token: string, workbenchId: string, accountId?: string) => {
  const projectAccount = accountId ?? devices.accountId;
  const [access] = await db
    .select({
      accountId: workbenches.accountId,
      userId: devices.accountId,
      workbenchId: workbenches.id,
      deviceId: devices.id,
      grantId: projectMembers.grantId,
    })
    .from(devices)
    .innerJoin(accounts, eq(accounts.id, devices.accountId))
    .innerJoin(workbenches, and(eq(workbenches.accountId, projectAccount), eq(workbenches.id, workbenchId)))
    .leftJoin(projectMembers, teamGrantFor(devices.accountId))
    .where(
      and(
        eq(devices.digest, digestCredential(token)),
        isNull(devices.removedAt),
        eq(accounts.state, "active"),
        relayEnabled(db, workbenches.accountId),
        or(
          eq(workbenches.accountId, devices.accountId),
          canUseTeamProject(db, workbenches.accountId, workbenches.id, devices.accountId),
        ),
      ),
    );
  if (!access) return null;
  const { grantId, ...identity } = access;
  return { ...identity, ...(grantId && { grantId }) };
};

export const findDevice = async (db: Reader, token: string) => {
  const [device] = await db
    .select({ accountId: devices.accountId, deviceId: devices.id })
    .from(devices)
    .innerJoin(accounts, eq(accounts.id, devices.accountId))
    .where(and(eq(devices.digest, digestCredential(token)), isNull(devices.removedAt), eq(accounts.state, "active")));
  return device ?? null;
};

export const accountOfCredential = async (db: Reader, token: string) => {
  const [device] = await db
    .select({ accountId: devices.accountId })
    .from(devices)
    .where(eq(devices.digest, digestCredential(token)));
  return device?.accountId ?? null;
};
