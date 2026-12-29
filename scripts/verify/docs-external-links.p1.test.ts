import { expect, test } from "bun:test";
import { checkUrls } from "./docs-external-links";

test("persistent rate limits need a browser check while missing pages and server errors fail", async () => {
  let rateLimits = 0;
  let mixedRequests = 0;
  using server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (request.method === "HEAD") return new Response(null, { status: 405 });
      const { pathname } = new URL(request.url);
      if (pathname === "/mixed") {
        return new Response(null, { status: ++mixedRequests === 1 ? 500 : 429 });
      }
      const status = Number(pathname.slice(1));
      if (status === 429) rateLimits++;
      return new Response(null, { status });
    },
  });

  const entry = (status: number) => ({
    url: new URL(String(status), server.url).href,
    status: `HTTP ${status}`,
    places: ["guide.md:9"],
  });
  const mixed = { ...entry(500), url: new URL("mixed", server.url).href };
  const entries = [entry(404), entry(410), entry(429), entry(500), mixed];
  const result = await checkUrls(new Map(entries.map(({ url, places }) => [url, places])));

  expect(mixedRequests).toBe(2);
  expect(rateLimits).toBe(2);
  expect(result.unverified).toEqual([entry(429)]);
  expect(result.failures).toEqual([entry(404), entry(410), entry(500), mixed]);
});
