import { describe, expect, mock, test } from "bun:test";
import { approveSessionHandler } from "./approve-session";

const createContext = (input: { id: string; body: { id: string; decision: "approve" | "deny" } }) => {
  const response: { status: number; body: unknown } = { status: 200, body: null };

  return {
    context: {
      get: () => true,
      req: {
        header: () => undefined,
        raw: new Request("http://localhost"),
        valid: (target: "param" | "json") => (target === "param" ? { id: input.id } : input.body),
      },
      json: (body: unknown, status: number) => {
        response.status = status;
        response.body = body;
        return response;
      },
    },
    response,
  };
};

describe("approveSessionHandler", () => {
  // The question channel owns `awaiting_input`. An approval answers only its own tool call.
  test("answers the approval without moving a session that waits on a question", async () => {
    const resume = mock(async () => ({ id: "session-1", project_id: "project-1", status: "in_progress" }));
    const handleResponse = mock(() => {});
    const deps = {
      accountService: { canApproveSession: async () => true },
      sessionService: {
        get: async () => ({ id: "session-1", project_id: "project-1", status: "awaiting_input" }),
        resume,
        store: {
          get: () => ({ approvalService: { handleResponse } }),
        },
      },
    } as unknown as Parameters<typeof approveSessionHandler>[0];

    const handler = approveSessionHandler(deps);
    const { context, response } = createContext({ id: "session-1", body: { id: "approval-1", decision: "approve" } });
    await handler(context as never, undefined as never);

    expect(response.status).toBe(200);
    expect(handleResponse).toHaveBeenCalledWith({ id: "approval-1", decision: "approve" });
    expect(resume).not.toHaveBeenCalled();
  });
});
