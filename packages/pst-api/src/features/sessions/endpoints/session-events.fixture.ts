import { expect } from "bun:test";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { EndpointApp } from "../../../test-utils/test-with-app";

type Event = { event_type: string; resource_id: string; payload_json: { to_status?: string } };
type Logged = {
  eventType: string;
  resourceId: string;
  projectId: string;
  resourceType: string;
  payload: Event["payload_json"];
};

export const sessionLogPath = (storageRoot: string, projectId: string, id: string) => {
  const file = `${createHash("sha256").update(id).digest("hex")}.jsonl`;
  return join(storageRoot, "files", Buffer.from(projectId).toString("base64url"), "session-events", file);
};

// Records retires the activity list. Check the actual per-session file after
// the request has completed, keeping the old host's HTTP assertions intact.
export const sessionEvents = async (
  host: EndpointApp,
  storageRoot: string,
  projectId: string,
  id: string,
  eventType?: string,
) => {
  const suffix = eventType ? `?event_type=${eventType}` : "";
  const response = await host.app.request(`/v1/sessions/${id}/activity${suffix}`);
  if (host.deps.extensionApiMode.storage === "legacy") {
    expect(response.status).toBe(200);
    const { events } = (await response.json()) as { events: Event[] };
    return events;
  }
  expect(response.status).toBe(404);
  const path = sessionLogPath(storageRoot, projectId, id);
  const text = await Bun.file(path).text();
  expect(text.endsWith("\n")).toBe(true);
  return text
    .trimEnd()
    .split("\n")
    .reverse()
    .map((line) => {
      const event: Logged = JSON.parse(line);
      expect(event).toMatchObject({ projectId, resourceId: id, resourceType: "session" });
      return { event_type: event.eventType, resource_id: event.resourceId, payload_json: event.payload };
    });
};
