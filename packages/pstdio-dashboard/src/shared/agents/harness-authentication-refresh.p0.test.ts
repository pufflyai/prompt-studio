import { expect, setSystemTime, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { refreshHarnessAuthentication } from "./harness-authentication-refresh";

test("authentication failure grace starts with the outage and resets after recovery", async () => {
  const queries = new QueryClient();
  const queryKey = ["harness-authentication", "project", "agent"];
  const read = (available: boolean) =>
    queries.fetchQuery({
      queryKey,
      queryFn: () =>
        refreshHarnessAuthentication(queries, queryKey, async () => {
          if (!available) throw new Error("Unavailable");
          return { status: "signed_in" };
        }),
      retry: false,
      staleTime: 0,
    });
  try {
    setSystemTime(1_000);
    await read(true);
    setSystemTime(121_000);
    const first = await read(false).catch((error: unknown) => error);
    expect(first).toMatchObject({ firstFailedAt: 121_000, message: "Unavailable" });
    setSystemTime(150_000);
    expect(await read(false).catch((error: unknown) => error)).toMatchObject({ firstFailedAt: 121_000 });
    expect(queries.getQueryData(queryKey)).toEqual({ status: "signed_in" });

    setSystemTime(151_000);
    await read(true);
    setSystemTime(250_000);
    expect(await read(false).catch((error: unknown) => error)).toMatchObject({ firstFailedAt: 250_000 });
  } finally {
    queries.clear();
    setSystemTime();
  }
});
