import {
  projectDeletionAcknowledgementSchema,
  projectDeletionServicePath,
  projectMoveServicePath,
  projectMoveStepSchema,
} from "pst-sync-contracts";
import { readBearer } from "./device-http";
import type { createManagerAuthentication } from "./manager-authentication";

export const projectDeletionServiceHttp = async (
  auth: ReturnType<typeof createManagerAuthentication>,
  request: Request,
  path: string,
) => {
  if (path !== projectDeletionServicePath && path !== projectMoveServicePath) return null;
  const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "cache-control": "no-store" } });
  const token = readBearer(request);
  const service = auth.projectDeletions;
  if (!token || !service.authenticate(token)) return json({ error: "Authentication unavailable" }, 401);
  const moves = path === projectMoveServicePath;
  if (request.method === "GET") return json(await (moves ? auth.projectMoves : service).jobs());
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (moves) {
    const input = projectMoveStepSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return json({ error: "Invalid project move step" }, 400);
    const { operationId, step } = input.data;
    return json({ accepted: await auth.projectMoves[step](operationId) });
  }
  const acknowledgement = projectDeletionAcknowledgementSchema.safeParse(await request.json().catch(() => null));
  if (!acknowledgement.success) return json({ error: "Invalid deletion acknowledgement" }, 400);
  const completed = await service.acknowledge(acknowledgement.data);
  return completed ? json(completed) : json({ error: "Unknown deletion operation" }, 404);
};
