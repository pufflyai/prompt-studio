import { z } from "zod";

// GitHub returns numeric IDs in JSON. Reject anything we cannot round-trip exactly.
export const githubId = z
  .string()
  .regex(/^[1-9]\d*$/)
  .refine((id) => Number.isSafeInteger(Number(id)));
