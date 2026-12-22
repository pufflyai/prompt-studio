import { describe, expect, test } from "bun:test";
import { sessionStatusPresentation } from "@pstdio/sdk/extensions";
import { buildSessionsSection, type TicketSession } from "./ticket-sessions-tree";

const session = (overrides: Partial<TicketSession> & { id: string }): TicketSession => ({
  title: `Session ${overrides.id}`,
  status: "in_progress",
  ...overrides,
});

const ticketAnchor = (ticketId: string) => ({ type: "ticket", id: ticketId });

describe("buildSessionsSection", () => {
  test("lists only sessions anchored to the ticket", () => {
    const sessions = [
      session({ id: "a", title: "Refine ticket: PS-1", anchors_json: [ticketAnchor("ticket-1")] }),
      session({ id: "b", title: "Refine ticket: PS-2", anchors_json: [ticketAnchor("ticket-2")] }),
      session({ id: "c", title: "Unanchored" }),
    ];

    const section = buildSessionsSection({ sessions, ticketId: "ticket-1" });

    expect(section?.id).toBe("sessions");
    expect(section?.nodes.map((node) => node.id)).toEqual(["session-a"]);
  });

  test("orders sessions by most recent activity first", () => {
    const sessions = [
      session({ id: "old", anchors_json: [ticketAnchor("ticket-1")], last_request_ended: "2026-01-01T00:00:00.000Z" }),
      session({ id: "new", anchors_json: [ticketAnchor("ticket-1")], last_request_ended: "2026-02-01T00:00:00.000Z" }),
    ];

    const section = buildSessionsSection({ sessions, ticketId: "ticket-1" });

    expect(section?.nodes.map((node) => node.id)).toEqual(["session-new", "session-old"]);
  });

  test("includes the sessions of every workspace linked to the ticket", () => {
    const sessions = [
      session({ id: "refine", anchors_json: [ticketAnchor("ticket-1")], updated_at: "2026-01-02T00:00:00.000Z" }),
    ];
    const workspaceSessions = [
      session({ id: "attempt-1", updated_at: "2026-01-03T00:00:00.000Z" }),
      session({ id: "attempt-2", updated_at: "2026-01-01T00:00:00.000Z" }),
    ];

    const section = buildSessionsSection({ sessions, ticketId: "ticket-1", workspaceSessions });

    expect(section?.nodes.map((node) => node.id)).toEqual(["session-attempt-1", "session-refine", "session-attempt-2"]);
  });

  test("lists a session anchored to the ticket and run in its workspace only once", () => {
    const shared = session({ id: "shared", anchors_json: [ticketAnchor("ticket-1")] });

    const section = buildSessionsSection({ sessions: [shared], ticketId: "ticket-1", workspaceSessions: [shared] });

    expect(section?.nodes.map((node) => node.id)).toEqual(["session-shared"]);
  });

  test("returns an empty row when the ticket has no sessions", () => {
    const section = buildSessionsSection({
      sessions: [session({ id: "a", anchors_json: [ticketAnchor("other")] })],
      ticketId: "ticket-1",
    });

    expect(section?.nodes).toMatchObject([{ label: "No sessions", disabled: true }]);
  });

  test("linked sessions match the session browser throughout the request lifecycle", () => {
    for (const [status, icon, color] of [
      ["in_progress", "loader-circle", "fg.info"],
      ["queued", "clock-alert", "fg.info"],
      ["awaiting_input", "circle-dot", "fg.warning"],
      ["cancelled", "circle-stop", "fg.warning"],
      ["failed", "circle-alert", "fg.error"],
      ["disconnected", "circle-pause", "fg.warning"],
      ["completed", "circle-check", "fg.success"],
    ] as const) {
      const item = session({ id: "run", status, last_request_started: "2026-01-01" });
      const node = buildSessionsSection({ sessions: [], ticketId: "ticket", workspaceSessions: [item] }).nodes[0];
      expect(node.resource).toMatchObject({
        icon,
        iconColor: color,
        iconLabel: sessionStatusPresentation({ status, lastRequestStarted: "2026-01-01", lastRequestEnded: null })
          .iconLabel,
      });
    }
    const empty = session({ id: "new", status: "completed", last_request_started: null, last_request_ended: null });
    expect(
      buildSessionsSection({ sessions: [], ticketId: "ticket", workspaceSessions: [empty] }).nodes[0].resource,
    ).toMatchObject({ icon: "circle-dashed", iconLabel: "Session status: pending" });
  });

  test("opens each session in the Sessions provider panel", () => {
    const sessions = [session({ id: "a", title: "Refine ticket: PS-1", anchors_json: [ticketAnchor("ticket-1")] })];

    const node = buildSessionsSection({ sessions, ticketId: "ticket-1" })?.nodes[0];

    expect(node?.icon).toBe("loader-circle");
    expect(node?.resource).toMatchObject({
      type: "session",
      extensionId: "pstdio",
      id: "a",
      label: "Refine ticket: PS-1",
      icon: "loader-circle",
      iconColor: "fg.info",
      iconLabel: sessionStatusPresentation({ status: "in_progress", lastRequestStarted: null, lastRequestEnded: null })
        .iconLabel,
    });
    const target = {
      kind: "panel",
      region: "side",
      panel: { extensionId: "pstdio.session-browser", kind: "placement", id: "conversation" },
      resource: { type: "session", extensionId: "pstdio", id: "a", label: "Refine ticket: PS-1" },
    } as const;
    expect(node?.target).toEqual(target);
  });
});
