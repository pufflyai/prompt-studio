import { stableRef } from "./model";
import { z } from "zod";

const text = z.string().trim().min(1).max(4000);
export const pullRequest = z
  .string()
  .trim()
  .regex(/^https:\/\/github\.com\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+\/pull\/[1-9]\d*\/?$/);
export const auditSchema = z.object({
  ticket: text,
  pullRequest: pullRequest.optional(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  title: text,
  choice: text,
  context: text.optional(),
  domain: text.max(80).optional(),
  rationale: text.optional(),
  alternative: text.optional(),
  ref: text.transform(stableRef),
  assessment: z.enum(["covered", "gap", "local", "conflict"]),
  approval: z.enum(["before", "review", "delegate"]),
  evidence: text,
});
export type Audit = z.infer<typeof auditSchema>;
export const auditKey = (item: Audit) => JSON.stringify(auditSchema.parse(item));
export const verdictSchema = z.object({
  type: z.literal("audit"),
  source: auditSchema,
  verdict: z.enum(["agree", "change", "delegate"]),
  feedback: z.string().trim().max(4000),
});
export type Verdict = z.infer<typeof verdictSchema>;
