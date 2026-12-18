import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { apiLogger } from "../../../lib/logger";

const grantSchema = z.object({
  projectId: z.string(),
  extensionId: z.string(),
  sourceIdentity: z.string(),
  names: z.array(z.string()),
  grantedAt: z.string(),
  credentialScope: z
    .object({
      origin: z.string().nullable(),
      verifiedNames: z.array(z.string()),
      requested: z.array(z.string()),
      accountSource: z.string(),
    })
    .optional(),
  secretRefs: z.record(z.string(), z.uuid()).optional(),
});
const fileSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  grants: z.array(grantSchema),
  pendingDeletes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
});

export type ProcessEnvironmentGrant = z.infer<typeof grantSchema>;

export const grantKey = (projectId: string, extensionId: string) => JSON.stringify([projectId, extensionId]);

export const readGrantFile = async (path: string) => {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { grants: new Map<string, ProcessEnvironmentGrant>(), pendingDeletes: [] as string[] };
    throw error;
  }
  let parsed: z.infer<typeof fileSchema> | undefined;
  try {
    parsed = fileSchema.parse(JSON.parse(text));
  } catch (error) {
    // Unreadable grants fail closed: nothing is granted until a person allows names again.
    apiLogger.warn(
      { err: error, event: "extension.process_environment.grants_unreadable", path },
      "Extension environment grants could not be read; nothing is granted until they are allowed again",
    );
  }
  return {
    grants: new Map(parsed?.grants.map((grant) => [grantKey(grant.projectId, grant.extensionId), grant])),
    pendingDeletes: parsed?.pendingDeletes ?? [],
  };
};

// A crash mid-write must leave either the previous grants or the new ones, never a torn file.
export const writeGrantFile = async (
  path: string,
  grants: Iterable<ProcessEnvironmentGrant>,
  pendingDeletes: string[] = [],
) => {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  // Older hosts must not mistake a stored credential for permission to
  // substitute the launch environment variable of the same name.
  const entries = [...grants];
  const version = pendingDeletes.length || entries.some((entry) => entry.secretRefs) ? 2 : 1;
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    await writeFile(
      temporary,
      `${JSON.stringify({ version, grants: entries, pendingDeletes: pendingDeletes.length ? pendingDeletes : undefined }, null, 2)}\n`,
      {
        mode: 0o600,
        flag: "wx",
      },
    );
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};
