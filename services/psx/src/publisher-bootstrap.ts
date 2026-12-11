import { z } from "zod";
import type { PsxDatabase } from "./database";
import { provisionPublisher } from "./publishers";

const seedSchema = z
  .array(
    z
      .object({
        namespace: z.string().regex(/^[a-z][a-z0-9-]*$/),
        ownerIssuer: z.url(),
        ownerSubject: z.string().min(1),
        tokenEnv: z
          .string()
          .regex(/^[A-Z][A-Z0-9_]*$/)
          .optional(),
      })
      .strict(),
  )
  .max(100);
/** Operator-supplied migration grants. No namespace is privileged or inferred from its name. */
export const bootstrapPublishers = async (database: PsxDatabase, env: Record<string, string | undefined>) => {
  if (!env.PSX_PUBLISHER_BOOTSTRAP) return;
  for (const seed of seedSchema.parse(JSON.parse(env.PSX_PUBLISHER_BOOTSTRAP))) {
    const token = seed.tokenEnv ? env[seed.tokenEnv] : undefined;
    if (seed.tokenEnv && !token) throw new Error("Missing configured publisher bootstrap credential");
    await provisionPublisher(database, seed.namespace, { issuer: seed.ownerIssuer, subject: seed.ownerSubject }, token);
  }
};
