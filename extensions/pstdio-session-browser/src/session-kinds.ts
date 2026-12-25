export const sessionKinds = {
  pin: { upgrade: { prefix: "pin:" }, indexes: [{ equality: ["/pinned"], orderBy: ["/order"] }] },
  "native-input": {
    upgrade: { prefix: "native-input:" },
    indexes: [
      { equality: ["/sessionId"], orderBy: ["/createdAt"] },
      { equality: ["/sessionId", "/state"], orderBy: ["/createdAt"] },
    ],
  },
  "native-inputs": { upgrade: { prefix: "native-inputs:" } },
  quota: { upgrade: { prefix: "quota:" } },
  setting: { upgrade: { kv: true } },
} as const;
