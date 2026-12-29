import type { DbClient } from "../../../db/connection.pglite";
import { activity_events } from "../../../db/schemas.pg";

const ACTIVITY_ACTOR_TYPES = ["user", "agent", "system"] as const;
const ACTIVITY_EVENT_SOURCES = ["ui", "api", "hook", "system", "agent"] as const;

type ActivityEventRecord = typeof activity_events.$inferSelect;

type ActorType = (typeof ACTIVITY_ACTOR_TYPES)[number];
type EventSource = (typeof ACTIVITY_EVENT_SOURCES)[number];

type CreateInput = {
  projectId: string;
  resourceType: string;
  resourceId: string;
  sourceExtensionId?: string | null;
  eventType: string;
  actorType: ActorType;
  actorId?: string;
  source: EventSource;
  summary: string;
  payloadJson: Record<string, unknown>;
};

const nowTimestamp = () => new Date().toISOString();

export const createActivityEventsDBService = (db: DbClient) => {
  const create = async (input: CreateInput) => {
    const record: ActivityEventRecord = {
      id: crypto.randomUUID(),
      project_id: input.projectId,
      resource_type: input.resourceType,
      resource_id: input.resourceId,
      source_extension_id: input.sourceExtensionId ?? null,
      event_type: input.eventType,
      actor_type: input.actorType,
      actor_id: input.actorId ?? null,
      source: input.source,
      summary: input.summary,
      payload_json: input.payloadJson,
      created_at: nowTimestamp(),
    };

    await db.insert(activity_events).values(record);
    return record;
  };

  return {
    create,
  };
};
