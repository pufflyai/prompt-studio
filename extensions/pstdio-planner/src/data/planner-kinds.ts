export const plannerKinds = {
  setting: { upgrade: { kv: true } },
  ticket: { text: ["/content"], upgrade: { prefix: "ticket:" } },
  tickets: { text: ["/value/content"] },
  "workspace-status-definitions": {},
  "workspace-status-values": {},
  "planner-review-requests": { text: ["/value/instructions"] },
  "planner-review-request-outcomes": {},
  "timeline.placements": { indexes: [{ equality: ["/value/deadlineId"] }] },
  templates: {},
  "template-preferences": {},
  "ticket-statuses": {},
  "ticket-tags": {},
} as const;
