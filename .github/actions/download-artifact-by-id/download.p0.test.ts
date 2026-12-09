import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { deflateRawSync } from "node:zlib";
import { type DownloadOptions, downloadArtifacts } from "./download.mts";

const api = "https://api.example.test";
const storage = "https://storage.example.test";
const resultsUrl = "https://results.example.test";
const service = `${resultsUrl}/twirp/github.actions.results.api.v1.ArtifactService`;
const resultsToken = `header.${Buffer.from(JSON.stringify({ scp: "Other:scope Actions.Results:run-backend:current-job" })).toString("base64url")}.signature`;
const results = { url: resultsUrl, token: resultsToken, runId: "7", repository: "owner/repo" };
let directory = "";

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "download-artifact-by-id-"));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

const zip = (files: Record<string, string>) => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const method = name.endsWith("/") ? 0 : 8;
    const data = method === 8 ? deflateRawSync(Buffer.from(text)) : Buffer.alloc(0);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(text.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(text.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directoryBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directoryBytes, end]);
};

interface FakeArtifact {
  name: string;
  run: number;
  files: Record<string, string>;
  expired?: boolean;
}

// Serves the two REST endpoints the action uses and records which requests carried the token.
// `respond` can replace any response, for example with a refusal or a broken archive stream.
const github = (
  artifacts: Record<string, FakeArtifact>,
  respond: (url: string, count: number) => Response | undefined = () => undefined,
) => {
  const authorized: string[] = [];
  const requests: string[] = [];
  let signatures = 0;
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    requests.push(url);
    if (new Headers(init?.headers).get("authorization") === "Bearer token") authorized.push(url);
    const replaced = respond(url, requests.filter((request) => request === url).length);
    if (replaced) return replaced;
    const blob = url.match(/^https:\/\/storage\.example\.test\/(\d+)\?sig=\d+$/);
    if (blob) return new Response(zip(artifacts[blob[1]].files));
    const [, id, download] = url.match(/\/repos\/owner\/repo\/actions\/artifacts\/(\d+)(\/zip)?$/) ?? [];
    const artifact = artifacts[id];
    if (!artifact) return new Response('{"message":"Not Found"}', { status: 404 });
    if (download)
      return new Response(null, { status: 302, headers: { location: `${storage}/${id}?sig=${++signatures}` } });
    const digest = `sha256:${createHash("sha256").update(zip(artifact.files)).digest("hex")}`;
    return Response.json({
      id: Number(id),
      name: artifact.name,
      expired: artifact.expired ?? false,
      expires_at: "2026-11-01T00:00:00Z",
      digest,
      workflow_run: { id: artifact.run },
    });
  };
  return { fetcher: fetcher as typeof fetch, authorized, requests };
};

const options = (fetcher: typeof fetch, overrides: Partial<DownloadOptions>): DownloadOptions => ({
  artifactIds: "",
  runId: "",
  path: directory,
  mergeMultiple: false,
  token: "token",
  repository: "owner/repo",
  apiUrl: api,
  fetch: fetcher,
  log: () => {},
  sleep: async () => {},
  ...overrides,
});

const tree = async (root: string) =>
  Object.fromEntries(
    await Promise.all(
      (await readdir(root, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map(async (entry) => {
          const file = join(entry.parentPath, entry.name);
          return [relative(root, file).replaceAll("\\", "/"), await readFile(file, "utf8")];
        }),
    ),
  );

const artifacts = {
  "200": { name: "plan", run: 7, files: { "plan.json": '{"jobs":[]}', "nested/": "", "nested/a.txt": "a" } },
  "300": { name: "identity", run: 7, files: { "production-candidate.json": "{}" } },
};

test("each artifact downloads by ID into its own named folder without the token reaching storage", async () => {
  const { fetcher, authorized } = github(artifacts);
  await downloadArtifacts(options(fetcher, { artifactIds: "200, 300", runId: "7" }));

  expect(await tree(directory)).toEqual({
    "plan/plan.json": '{"jobs":[]}',
    "plan/nested/a.txt": "a",
    "identity/production-candidate.json": "{}",
  });
  expect(authorized.some((url) => url.startsWith(storage))).toBe(false);
});

test("merge-multiple extracts every artifact directly into the path", async () => {
  const { fetcher } = github(artifacts);
  await downloadArtifacts(options(fetcher, { artifactIds: "200\n300", mergeMultiple: true }));

  expect(await tree(directory)).toEqual({
    "plan.json": '{"jobs":[]}',
    "nested/a.txt": "a",
    "production-candidate.json": "{}",
  });
});

test("a same-run artifact downloads by its exact ID through Actions Results and checks its digest", async () => {
  const id = "9007199254740993";
  const archive = zip({ "plan.json": '{"jobs":[]}' });
  const signedUrl = `${storage}/${id}?sig=1`;
  const log: string[] = [];
  const calls: string[] = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    const headers = new Headers(init?.headers);
    if (url === signedUrl) {
      expect(headers.has("authorization")).toBe(false);
      return new Response(archive);
    }
    expect(headers.get("authorization")).toBe(`Bearer ${resultsToken}`);
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body));
    if (url === `${service}/ListArtifacts`) {
      expect(body).toEqual({
        workflow_run_backend_id: "run-backend",
        workflow_job_run_backend_id: "current-job",
        id_filter: id,
      });
      return Response.json({
        artifacts: [
          {
            database_id: id,
            workflow_run_backend_id: "run-backend",
            workflow_job_run_backend_id: "upload-job",
            name: "plan",
            digest: `sha256:${"0".repeat(64)}`,
          },
        ],
      });
    }
    expect(url).toBe(`${service}/GetSignedArtifactURL`);
    expect(body).toEqual({
      workflow_run_backend_id: "run-backend",
      workflow_job_run_backend_id: "upload-job",
      name: "plan",
    });
    return Response.json({ signed_url: signedUrl });
  };

  await downloadArtifacts(
    options(fetcher as typeof fetch, {
      artifactIds: id,
      runId: "7",
      results,
      log: (line) => void log.push(line),
    }),
  );

  expect(calls).toEqual([`${service}/ListArtifacts`, `${service}/GetSignedArtifactURL`, signedUrl]);
  expect(log).toContain(
    "::warning::Artifact 'plan' digest validation failed. Please verify the integrity of the artifact.",
  );
  expect(await tree(directory)).toEqual({ "plan/plan.json": '{"jobs":[]}' });
});

test.each([
  ["artifact ID", { database_id: "300", workflow_run_backend_id: "run-backend" }],
  ["workflow run", { database_id: "200", workflow_run_backend_id: "other-run" }],
] as const)("refuses an Actions Results artifact with the wrong %s", async (_field, identity) => {
  const fetcher = (async (input: string | URL | Request) => {
    expect(String(input)).toBe(`${service}/ListArtifacts`);
    return Response.json({
      artifacts: [{ ...identity, name: "plan", workflow_job_run_backend_id: "upload-job" }],
    });
  }) as typeof fetch;

  await expect(downloadArtifacts(options(fetcher, { artifactIds: "200", runId: "7", results }))).rejects.toThrow(
    "Actions Results returned an unexpected identity for artifact 200",
  );
});

test("a failed-job rerun downloads the earlier attempt's exact artifact from the same public run", async () => {
  const { fetcher, requests, authorized } = github(
    { ...artifacts, "200": { ...artifacts["200"], name: "test-plan-attempt-1" } },
    (url) =>
      url === `${service}/ListArtifacts`
        ? Response.json({
            artifacts: [
              {
                database_id: "200",
                workflow_run_backend_id: "prior-attempt-backend",
                workflow_job_run_backend_id: "upload-job",
                name: "test-plan-attempt-1",
              },
            ],
          })
        : undefined,
  );
  await downloadArtifacts(options(fetcher, { artifactIds: "200", runId: "7", runAttempt: "2", results }));

  const metadata = `${api}/repos/owner/repo/actions/artifacts/200`;
  expect(requests).toEqual([metadata, `${metadata}/zip`, `${storage}/200?sig=1`]);
  expect(authorized).toEqual([metadata, `${metadata}/zip`]);
  expect(await tree(directory)).toEqual({
    "test-plan-attempt-1/plan.json": '{"jobs":[]}',
    "test-plan-attempt-1/nested/a.txt": "a",
  });
});

test.each([
  ["ID", { id: 300 }, "REST returned an unexpected ID for artifact 200"],
  ["run", { workflow_run: { id: 8 } }, "belongs to run 8, not 7"],
  ["digest", { digest: undefined }, "does not provide a digest"],
  ["archive", { digest: `sha256:${"0".repeat(64)}` }, "digest validation failed"],
] as const)("a failed-job rerun rejects a mismatched artifact %s", async (_field, override, error) => {
  const metadata = `${api}/repos/owner/repo/actions/artifacts/200`;
  const { fetcher } = github(artifacts, (url) =>
    url === metadata
      ? Response.json({
          id: 200,
          name: "test-plan-attempt-1",
          workflow_run: { id: 7 },
          ...override,
        })
      : undefined,
  );

  await expect(
    downloadArtifacts(options(fetcher, { artifactIds: "200", runId: "7", runAttempt: "2", currentRunId: "7" })),
  ).rejects.toThrow(error);
  expect(await tree(directory)).toEqual({});
});

test("cross-run and cross-repository downloads still use REST when Actions Results is available", async () => {
  const { fetcher, requests } = github(artifacts);
  await downloadArtifacts(
    options(fetcher, {
      artifactIds: "200",
      runId: "7",
      results: { ...results, runId: "8" },
    }),
  );
  await downloadArtifacts(
    options(fetcher, {
      artifactIds: "300",
      runId: "7",
      results: { ...results, repository: "owner/other" },
    }),
  );

  expect(requests.filter((url) => url.startsWith(api))).toHaveLength(4);
  expect(requests.some((url) => url.startsWith(resultsUrl))).toBe(false);
});

test("a missing, expired or other-run artifact fails clearly", async () => {
  const { fetcher } = github({ ...artifacts, "400": { name: "old", run: 7, files: {}, expired: true } });

  await expect(downloadArtifacts(options(fetcher, { artifactIds: "999" }))).rejects.toThrow(
    "Artifact 999 was not found in owner/repo",
  );
  await expect(downloadArtifacts(options(fetcher, { artifactIds: "400" }))).rejects.toThrow(
    "Artifact 400 (old) expired at 2026-11-01T00:00:00Z",
  );
  await expect(downloadArtifacts(options(fetcher, { artifactIds: "200", runId: "8" }))).rejects.toThrow(
    "Artifact 200 (plan) belongs to run 7, not 8",
  );
});

test("an archive entry cannot escape the destination", async () => {
  const { fetcher } = github({ "500": { name: "unsafe", run: 7, files: { "../escape.txt": "x" } } });

  await expect(downloadArtifacts(options(fetcher, { artifactIds: "500", mergeMultiple: true }))).rejects.toThrow(
    "Refusing to extract '../escape.txt'",
  );
});

const metadataUrl = `${api}/repos/owner/repo/actions/artifacts/300`;

test("rate-limit refusals are waited out until the limit resets", async () => {
  const waits: number[] = [];
  const now = 1_800_000_000_000;
  const { fetcher } = github(artifacts, (url, count) => {
    if (url !== metadataUrl) return;
    if (count === 1)
      return Response.json(
        { message: "API rate limit exceeded" },
        { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(now / 1000 + 30) } },
      );
    if (count === 2)
      return Response.json(
        { message: "You have exceeded a secondary rate limit" },
        { status: 403, headers: { "retry-after": "7" } },
      );
  });
  await downloadArtifacts(
    options(fetcher, {
      artifactIds: "300",
      mergeMultiple: true,
      now: () => now,
      sleep: async (ms) => void waits.push(ms),
    }),
  );

  expect(waits).toEqual([30_000, 7_000]);
  expect(await tree(directory)).toEqual({ "production-candidate.json": "{}" });
});

test("a permission refusal fails at once with GitHub's reason", async () => {
  const { fetcher, requests } = github(artifacts, (url) =>
    url === metadataUrl
      ? Response.json({ message: "Resource not accessible by integration" }, { status: 403 })
      : undefined,
  );

  await expect(downloadArtifacts(options(fetcher, { artifactIds: "300" }))).rejects.toThrow(
    "Cannot read artifact 300: HTTP 403: Resource not accessible by integration",
  );
  expect(requests).toEqual([metadataUrl]);
});

test("an archive dropped mid-transfer restarts with a fresh signed URL", async () => {
  const { fetcher, requests } = github(artifacts, (url) => {
    if (!url.endsWith("?sig=1")) return;
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b]));
          controller.error(new TypeError("terminated"));
        },
      }),
    );
  });
  await downloadArtifacts(options(fetcher, { artifactIds: "300", mergeMultiple: true }));

  expect(requests.filter((url) => url.startsWith(storage))).toEqual([`${storage}/300?sig=1`, `${storage}/300?sig=2`]);
  expect(await tree(directory)).toEqual({ "production-candidate.json": "{}" });
});

test("a stalled archive transfer times out instead of hanging", async () => {
  const { fetcher, requests } = github(artifacts, (url) => {
    if (!url.startsWith(storage)) return;
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([0x50, 0x4b]));
        },
      }),
    );
  });

  await expect(downloadArtifacts(options(fetcher, { artifactIds: "300", idleTimeoutMs: 20 }))).rejects.toThrow(
    "The download stalled for 20 ms",
  );
  expect(requests.filter((url) => url.startsWith(storage))).toHaveLength(5);
});
