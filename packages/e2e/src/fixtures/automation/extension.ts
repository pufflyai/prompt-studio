export default {
  commands: [{ id: "heartbeat", ref: { kind: "command", id: "heartbeat" }, title: "Heartbeat", run: () => {} }],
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
