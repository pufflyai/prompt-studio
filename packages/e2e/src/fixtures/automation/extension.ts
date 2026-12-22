export default {
  commands: [{ id: "heartbeat", ref: { kind: "command", id: "heartbeat" }, title: "Heartbeat", run: () => {} }],
  connections: [
    {
      id: "archive",
      ref: { kind: "connection", id: "archive" },
      label: "Archive",
      transport: "http",
      auth: { type: "bearer" },
      allowedMethods: ["GET"],
      allowedPathPrefixes: ["/archive"],
    },
    {
      id: "reports",
      ref: { kind: "connection", id: "reports" },
      label: "Reports",
      transport: "http",
      auth: {
        type: "oauth",
        flow: "device",
        baseUrl: "https://example.test",
        authorizationEndpoint: "https://example.test/device",
        tokenEndpoint: "https://example.test/token",
        clientId: "test",
        scopes: ["read"],
      },
      allowedMethods: ["GET"],
      allowedPathPrefixes: ["/reports"],
    },
  ],
  schedules: [
    {
      id: "heartbeat",
      ref: { kind: "schedule", id: "heartbeat" },
      title: "Contract heartbeat",
      schedule: "0 3 * * *",
      command: { kind: "command", id: "heartbeat" },
    },
    {
      id: "status-check",
      ref: { kind: "schedule", id: "status-check" },
      title: "Contract status check",
      schedule: "0 4 * * *",
      command: { kind: "command", id: "heartbeat" },
    },
  ],
};
