const unavailable = async () => {
  throw new Error("No connections are configured in this test");
};

export const fixtureConnections = {
  request: unavailable,
  oauthStatus: unavailable,
  callTool: unavailable,
  stream: async function* () {
    yield { type: "end" } as const;
  },
};
