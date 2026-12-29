import { z } from "zod";
import type { ResourceParticipant, ResourceViewParticipant } from "./extension-kernel/types/resource-access";

const field = z.enum(["string", "number", "boolean", "strings"]);
const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/);
const shape = z.record(name, field);
export const resourceLiveDefinitionSchema = z.strictObject({ state: shape, events: z.record(name, shape) });
export type ResourceLiveDefinition = z.infer<typeof resourceLiveDefinitionSchema>;
const value = z.record(
  name,
  z.union([z.string().max(512), z.number().finite(), z.boolean(), z.array(z.string().max(128)).max(32), z.null()]),
);
export const resourceLiveMessageSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("state"), value: value.nullable() }),
  z.strictObject({ kind: z.literal("event"), name, value }),
]);
export const resourceLiveFrameSchema = z.strictObject({
  version: z.literal(1),
  viewId: z.uuid(),
  sequence: z.number().int().positive(),
  recipients: z.array(z.uuid()).max(128).optional(),
  at: z.number().int().positive(),
  message: z.union([resourceLiveMessageSchema, z.strictObject({ kind: z.literal("leave") })]),
});
export type ResourceLiveFrame = z.infer<typeof resourceLiveFrameSchema>;
export type ResourceLiveMessage = z.infer<typeof resourceLiveMessageSchema>;
export type ResourceLiveValue = z.infer<typeof value>;
export type ResourceLiveResult = "sent" | "unavailable" | "invalid" | "limited";
export type ResourceLiveUpdate<
  State extends ResourceLiveValue = ResourceLiveValue,
  Events extends Record<string, ResourceLiveValue> = Record<string, ResourceLiveValue>,
> =
  | { kind: "ready"; viewId: string }
  | { kind: "unavailable" }
  | {
      kind: "snapshot";
      people: Array<
        Pick<ResourceParticipant, "personId" | "displayName"> & {
          /** Another view belonging to the current person. */
          self?: true;
          views: Array<{ deviceId: string; viewId: string; state: State | null }>;
        }
      >;
    }
  | {
      [Name in keyof Events & string]: {
        kind: "event";
        sender: ResourceViewParticipant;
        name: Name;
        value: Events[Name];
      };
    }[keyof Events & string];

export const validResourceMessage = (definition: ResourceLiveDefinition, message: ResourceLiveMessage) => {
  if (new TextEncoder().encode(JSON.stringify(message)).length > 3000) return false;
  if (message.value === null) return true;
  const fields = message.kind === "state" ? definition.state : definition.events[message.name];
  if (!fields || typeof fields !== "object" || Object.keys(message.value).length !== Object.keys(fields).length)
    return false;
  return Object.entries(message.value).every(([key, v]) => {
    if (!Object.hasOwn(fields, key)) return false;
    if (v === null) return message.kind === "state";
    return Array.isArray(v) ? fields[key] === "strings" : typeof v === fields[key];
  });
};
