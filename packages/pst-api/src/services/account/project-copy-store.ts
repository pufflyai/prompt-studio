import { serviceAddress } from "pst-sync/relay";
import { identitySchema, projectDeletionStatusSchema } from "pst-sync-contracts";
import { z } from "zod";
import { AccountRequestError } from "./account-errors";
import type { ScopedDeviceLogin } from "./native-store";
import { readPrivateFile, serializeNativeWrite, writePrivateFile } from "./private-file";

const copySchema = z.strictObject({
  managerOrigin: z.string().transform(serviceAddress),
  accountId: identitySchema,
  userId: identitySchema.optional(),
  deviceId: identitySchema,
  projectId: identitySchema,
  name: z.string(),
  phase: z.enum(["removing", "cloud-only", "downloading"]),
  automatic: z.literal(true).optional(),
  /** The new folder a person chose for the project's files when downloading it. */
  folder: z.string().optional(),
});
const rosterSchema = z.strictObject({
  managerOrigin: z.string().transform(serviceAddress),
  accountId: identitySchema,
  userId: identitySchema.optional(),
  deviceId: identitySchema,
  ids: z.array(identitySchema),
  deletions: z.array(projectDeletionStatusSchema),
  projectDeletion: z.boolean(),
});
const teamProjectSchema = z.strictObject({
  projectId: identitySchema,
  accountId: identitySchema,
  managerOrigin: copySchema.shape.managerOrigin,
});
type TeamProject = z.infer<typeof teamProjectSchema>;
const teamAdmissionSchema = teamProjectSchema.extend({
  userId: identitySchema,
  deviceId: identitySchema,
  grantId: identitySchema,
  revoked: z.boolean().optional(),
});
export type TeamAdmission = z.infer<typeof teamAdmissionSchema>;

const copyFileSchema = z.strictObject({
  copies: z.array(copySchema),
  /** Downloads whose project left the personal list, until every team was read and none of them has it. */
  departed: z.array(copySchema).default([]),
  rosters: z.array(rosterSchema).default([]),
  teamProjects: z.array(teamProjectSchema).default([]),
  teamAdmissions: z.array(teamAdmissionSchema).default([]),
});
type ProjectRoster = z.infer<typeof rosterSchema>;

export type ProjectCopy = z.infer<typeof copySchema>;
type AccountDevice = Pick<ScopedDeviceLogin, "managerOrigin" | "accountId" | "userId" | "deviceId">;
type CopyIdentity = AccountDevice & Pick<ProjectCopy, "projectId">;

export const projectCopyAccount = ({ managerOrigin, accountId }: AccountDevice) => ({ managerOrigin, accountId });

const matches = (row: AccountDevice, identity: AccountDevice) =>
  row.managerOrigin === identity.managerOrigin &&
  row.accountId === identity.accountId &&
  row.userId === identity.userId &&
  row.deviceId === identity.deviceId;
const isCopy = (row: ProjectCopy, key: CopyIdentity) => row.projectId === key.projectId && matches(row, key);
const sameAdmission = (left: TeamAdmission, right: TeamAdmission) =>
  left.projectId === right.projectId && matches(left, right);

const checkDownloadMembership = (rosters: ProjectRoster[], copy: ProjectCopy) => {
  const roster = rosters.find((row) => matches(row, copy));
  if (roster && !roster.ids.includes(copy.projectId))
    throw new AccountRequestError("This project is no longer available to download");
};

/** Downloads after a new roster. Ones whose project left wait, and ones whose project is back continue. */
const settleDownloads = (
  current: z.infer<typeof copyFileSchema>,
  next: ProjectRoster,
  previous: ProjectRoster | undefined,
  canConfirmDeparture: boolean,
) => {
  // A personal project that left a known roster stopped syncing on another device.
  // A missing team grant or a never-confirmed partial download has a different lifecycle.
  const departed = new Set(next.userId ? [] : previous?.ids);
  for (const id of next.ids) departed.delete(id);
  for (const deletion of next.deletions) departed.delete(deletion.workbenchId);
  const returned = new Set(next.ids);
  const isBack = (copy: ProjectCopy) => matches(copy, next) && returned.has(copy.projectId);
  const left = current.departed.filter((copy) => !isBack(copy));
  const back = current.departed.filter((copy) => isBack(copy) && !current.copies.some((row) => isCopy(row, copy)));
  const copies = current.copies.filter((copy) => {
    if (copy.phase !== "downloading" || !matches(copy, next) || !departed.has(copy.projectId)) return true;
    if (canConfirmDeparture) {
      left.push(copy);
      return false;
    }
    // Keep the last confirmed membership until Relay access and deletion receipts can both be read.
    next.ids.push(copy.projectId);
    return true;
  });
  return { copies: [...copies, ...back], departed: left };
};

// The catalog survives logout without putting the choice or device credential into synced content.
export const createProjectCopyStore = (accountFile: string) => {
  const path = `${accountFile}.project-copies.json`;
  const read = () =>
    readPrivateFile(path, copyFileSchema, {
      copies: [],
      departed: [],
      rosters: [],
      teamProjects: [],
      teamAdmissions: [],
    });
  return {
    announcedProjectIds: (deviceId: string) =>
      serializeNativeWrite(path, async () => {
        const { rosters, copies } = await read();
        return new Set([
          ...rosters
            .filter((roster) => roster.deviceId === deviceId)
            .flatMap(({ ids, deletions }) => [...ids, ...deletions.map(({ workbenchId }) => workbenchId)]),
          ...copies.filter((copy) => copy.deviceId === deviceId).map(({ projectId }) => projectId),
        ]);
      }),
    teamProjects: () => serializeNativeWrite(path, async () => (await read()).teamProjects),
    teamAdmissions: (login: Pick<ScopedDeviceLogin, "managerOrigin" | "accountId" | "deviceId">) =>
      serializeNativeWrite(path, async () =>
        (await read()).teamAdmissions.filter(
          (row) =>
            row.managerOrigin === login.managerOrigin &&
            row.userId === login.accountId &&
            row.deviceId === login.deviceId,
        ),
      ),
    rememberTeamAdmissions: (admitted: TeamAdmission[]) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const previous = current.teamAdmissions.filter((row) => !admitted.some((next) => sameAdmission(row, next)));
        await writePrivateFile(path, {
          ...current,
          teamAdmissions: [...previous, ...admitted.map((row) => teamAdmissionSchema.parse(row))],
        });
      }),
    recordTeamAdmissionAccess: (
      login: Pick<ScopedDeviceLogin, "managerOrigin" | "accountId" | "deviceId">,
      projectId: string,
      grantId: string | null,
    ) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        let changed = false;
        const teamAdmissions = current.teamAdmissions.map((row) => {
          if (
            row.managerOrigin !== login.managerOrigin ||
            row.userId !== login.accountId ||
            row.deviceId !== login.deviceId ||
            row.projectId !== projectId
          )
            return row;
          // Keep the old grant identity so returning access still requires normal sync admission.
          const revoked = grantId !== row.grantId;
          if (Boolean(row.revoked) === revoked) return row;
          changed = true;
          return { ...row, revoked };
        });
        if (changed) await writePrivateFile(path, { ...current, teamAdmissions });
      }),
    bindTeamProject: (binding: TeamProject, canClaim: () => Promise<boolean>) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const existing = current.teamProjects.find(({ projectId }) => projectId === binding.projectId);
        if (existing)
          return existing.accountId === binding.accountId && existing.managerOrigin === binding.managerOrigin;
        if (!(await canClaim())) return false;
        await writePrivateFile(path, {
          ...current,
          teamProjects: [...current.teamProjects, teamProjectSchema.parse(binding)],
        });
        return true;
      }),
    /**
     * The project's Cloud account changed and its data came along. This device's choices and its admitted access
     * move with it in one write, so the copy continues instead of returning as an old one.
     */
    changePlace: (
      login: Pick<ScopedDeviceLogin, "managerOrigin" | "accountId" | "deviceId">,
      move: { projectId: string; from: string; to: string; grantId?: string },
    ) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const { projectId, from, to, grantId } = move;
        const { managerOrigin, deviceId, accountId: person } = login;
        const scope = (accountId: string) => ({
          managerOrigin,
          deviceId,
          projectId,
          accountId,
          ...(accountId !== person && { userId: person }),
        });
        const isFrom = (row: ProjectCopy) => isCopy(row, scope(from));
        const isTo = (row: ProjectCopy) => isCopy(row, scope(to));
        // A refresh can follow the project before the request that moved it gets its answer.
        const copy = current.copies.find(isFrom) ?? current.departed.find(isFrom) ?? current.copies.find(isTo);
        const others = current.copies.filter((row) => !isFrom(row) && !isTo(row));
        const { userId: _, ...choice } = copy ?? {};
        await writePrivateFile(path, {
          ...current,
          copies: copy ? [...others, copySchema.parse({ ...choice, ...scope(to) })] : others,
          departed: current.departed.filter((row) => !isFrom(row)),
          teamProjects: [
            ...current.teamProjects.filter((row) => row.projectId !== projectId),
            ...(to === person ? [] : [{ projectId, accountId: to, managerOrigin }]),
          ],
          teamAdmissions: [
            ...current.teamAdmissions.filter(
              (row) => row.projectId !== projectId || (!matches(row, scope(from)) && !matches(row, scope(to))),
            ),
            ...(to !== person && grantId ? [teamAdmissionSchema.parse({ ...scope(to), grantId })] : []),
          ],
        });
      }),
    forAccount: (identity: AccountDevice) =>
      serializeNativeWrite(path, async () => (await read()).copies.filter((row) => matches(row, identity))),
    forDevice: (deviceId: string) =>
      serializeNativeWrite(path, async () => (await read()).copies.filter((row) => row.deviceId === deviceId)),
    roster: (identity: AccountDevice) =>
      serializeNativeWrite(path, async () => (await read()).rosters.find((row) => matches(row, identity))),
    rememberRoster: (
      identity: AccountDevice,
      roster: Pick<ProjectRoster, "ids" | "deletions" | "projectDeletion">,
      canConfirmDeparture: boolean,
    ) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const { managerOrigin, accountId, userId, deviceId } = identity;
        const next = rosterSchema.parse({ managerOrigin, accountId, userId, deviceId, ...roster });
        const previous = current.rosters.find((row) => matches(row, identity));

        const settled = settleDownloads(current, next, previous, canConfirmDeparture);
        if (JSON.stringify(previous) === JSON.stringify(next)) return;
        const otherDevices = current.rosters.filter((row) => !matches(row, identity));
        await writePrivateFile(path, {
          ...current,
          ...settled,
          rosters: [...otherDevices, next],
        });
      }),
    forgetDeparted: (identity: AccountDevice) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const departed = current.departed.filter((row) => !matches(row, identity));
        if (departed.length !== current.departed.length) await writePrivateFile(path, { ...current, departed });
      }),
    /** The project can have changed place while its files were removed, so this finds it wherever it is now. */
    finishRemoval: ({ managerOrigin, deviceId, projectId }: ProjectCopy) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const copies = current.copies.map((row) =>
          row.phase === "removing" &&
          row.projectId === projectId &&
          row.deviceId === deviceId &&
          row.managerOrigin === managerOrigin
            ? { ...row, phase: "cloud-only" as const }
            : row,
        );
        await writePrivateFile(path, { ...current, copies });
      }),
    stopDownload: (key: CopyIdentity) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const copies = current.copies.filter((copy) => !isCopy(copy, key) || copy.phase !== "downloading");
        const roster = current.rosters.find((row) => matches(row, key));
        if (copies.length === current.copies.length && !roster?.ids.includes(key.projectId)) return;
        if (roster) roster.ids = roster.ids.filter((id) => id !== key.projectId);
        await writePrivateFile(path, { ...current, copies });
      }),
    recordDiscovery: (record: ProjectCopy) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const copy = copySchema.parse(record);
        checkDownloadMembership(current.rosters, copy);
        const existing = current.copies.find((row) => isCopy(row, copy));
        if (existing) return existing.phase === "downloading";
        await writePrivateFile(path, { ...current, copies: [...current.copies, copy] });
        return true;
      }),
    write: (record: ProjectCopy) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const copy = copySchema.parse(record);
        if (copy.phase === "downloading") checkDownloadMembership(current.rosters, copy);
        await writePrivateFile(path, {
          ...current,
          copies: [...current.copies.filter((row) => !isCopy(row, copy)), copy],
        });
      }),
    forget: (key: CopyIdentity) =>
      serializeNativeWrite(path, async () => {
        const current = await read();
        const kept = current.copies.filter((row) => !isCopy(row, key));
        if (kept.length !== current.copies.length) await writePrivateFile(path, { ...current, copies: kept });
      }),
  };
};
