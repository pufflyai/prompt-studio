import { makeCommandContext as create } from "@pstdio/sdk/testing";
export const makeCommandContext = (input: Parameters<typeof create>[0]) => {
  const ctx = create(input);
  ctx.connections.oauthStatus = async () => ({ status: "disconnected" });
  return ctx;
};
