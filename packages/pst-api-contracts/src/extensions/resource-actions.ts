import { z } from "zod";
import { localizableStringSchema } from "./common";
import { actionConditionSchema, localRefOf } from "./view-presentation";
import { contributionRefSchema, resourceKindRefSchema } from "./workbench-refs-metadata";

/** What an extension declares for the resources of one kind. */
export const resourceActionSchema = z.strictObject({
  command: localRefOf("command"),
  resource: localRefOf("resource-kind"),
  label: localizableStringSchema.optional(),
  icon: z.string().optional(),
  when: actionConditionSchema,
  disabledWhen: actionConditionSchema,
  disabledReason: localizableStringSchema.optional(),
});

export const resourceActionRecordSchema = resourceActionSchema.extend({
  id: z.string(),
  extensionId: z.string(),
  command: contributionRefSchema("command"),
  resource: resourceKindRefSchema,
});
