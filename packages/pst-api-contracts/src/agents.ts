import { z } from "zod";
import { AGENT_CAPABILITIES } from "./harness";

export const agentAvailabilityTypeSchema = z.enum(["INSTALLED", "NOT_FOUND"]);

export const agentSkillsLayoutSchema = z.object({
  dir: z.string(),
  global_dir: z.string(),
});

// Mirrors ParamDescriptor: labels are Localizable so a harness can ship
// translated copy for its run params.
const localizableSchema = z.union([z.string(), z.object({ $l10n: z.string(), default: z.string().optional() })]);

const harnessParamBaseSchema = z.object({
  control: z.literal("command").optional(),
  label: localizableSchema.optional(),
  description: localizableSchema.optional(),
  required: z.boolean().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const harnessParamOptionSchema = z.object({
  label: z.string(),
  localizedLabel: localizableSchema.optional(),
  value: z.string(),
  icon: z.string().optional(),
});

export const harnessSelectParamSchema = harnessParamBaseSchema.extend({
  type: z.literal("select"),
  defaultValue: z.string().optional(),
  options: z.array(harnessParamOptionSchema),
});

export const harnessBooleanParamSchema = harnessParamBaseSchema.extend({
  type: z.literal("boolean"),
  defaultValue: z.boolean().optional(),
});

export const harnessParamDescriptorSchema = z.union([harnessSelectParamSchema, harnessBooleanParamSchema]);
export const harnessParamsSchema = z.record(z.string(), harnessParamDescriptorSchema);

export const agentInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Exact registered owning extension, independent of the harness ID spelling. */
  extensionId: z.string().optional(),
  /** Installed manifest icon: named glyph or resolved package SVG data URL. */
  icon: z.string().optional(),
  availability: z.object({
    type: agentAvailabilityTypeSchema,
    /** Why the harness cannot run, such as a missing or too-old CLI. */
    reason: z.string().optional(),
    /** The probe got no answer (slow or restarting backend), so NOT_FOUND is not confirmed. */
    inconclusive: z.boolean().optional(),
  }),
  /** Present when the harness declares skill directories. */
  skills: agentSkillsLayoutSchema.optional(),
  /** Present when the harness declares discrete run params. */
  params: harnessParamsSchema.optional(),
  capabilities: z.array(z.enum(AGENT_CAPABILITIES)),
  /** The harness offers a model choice. A harness without one, such as a remote machine, picks its own model. */
  supportsHistory: z.boolean().optional(),
  supportsModels: z.boolean(),
  /** The harness can answer a prompt without a session. Older hosts omit it. */
  supportsTextGeneration: z.boolean().optional(),
});

export const agentModelSchema = z.object({
  id: z.string(),
  label: z.string().optional(),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
  paramOverrides: z.record(z.string(), harnessParamDescriptorSchema.nullable()).optional(),
});

export type AgentAvailabilityType = z.infer<typeof agentAvailabilityTypeSchema>;
export type AgentInfo = z.infer<typeof agentInfoSchema>;
export type AgentModel = z.infer<typeof agentModelSchema>;
export type AgentSkillsLayout = z.infer<typeof agentSkillsLayoutSchema>;
export type HarnessParamDescriptorInfo = z.infer<typeof harnessParamDescriptorSchema>;
export type HarnessParamsInfo = z.infer<typeof harnessParamsSchema>;

export { findAgentModel, resolveAgentModelParams } from "./agent-model-params";

/** Bare provider id of a (possibly namespaced) harness id, e.g. "pstdio.harness-claude-code.harness.claude-code" -> "claude-code". */
export const harnessLocalId = (id: string) => id.slice(id.lastIndexOf(".") + 1);

export const agentDetailsSchema = agentInfoSchema.extend({
  skills: agentSkillsLayoutSchema.extend({ globalDir: z.string() }).optional(),
});
export type AgentDetails = z.infer<typeof agentDetailsSchema>;
