import { serviceFailures } from "pstdio-service-telemetry";
import { z } from "zod";

const timestamp = z.string().regex(/^\d{19}$/);
const window = z.strictObject({ start: timestamp, end: timestamp });
const results = z.object({
  status: z.literal("success"),
  data: z.object({
    result: z
      .array(
        z.object({
          stream: z.object({ service: z.enum(["relay", "manager"]) }),
          values: z.array(z.tuple([timestamp, z.string().max(4096)])).max(200),
        }),
      )
      .max(50),
  }),
});

export function failureSearch(params: URLSearchParams, environment: string) {
  const parsed = window.safeParse(Object.fromEntries(params));
  if (!parsed.success) return;
  const { start, end } = parsed.data;
  const duration = BigInt(end) - BigInt(start);
  if (duration < 0n || duration > 30n * 86_400_000_000_000n + 1n) return;
  return new URLSearchParams({
    query: `{environment="${environment}",service=~"relay|manager"}`,
    direction: "backward",
    start,
    end,
    limit: "200",
  });
}

const failure = z.object({ body: z.string(), attributes: z.object({ cause: z.string() }).optional() });
const causePart = "[A-Za-z0-9_.-]{1,48}(?::[A-Za-z0-9_.-]{1,48}){0,2}";
const redactedCause = new RegExp(`^${causePart}(?:<-${causePart})?$`);

function describeFailure(line: string) {
  let code = line;
  let cause: string | undefined;
  try {
    const parsed = failure.safeParse(JSON.parse(line));
    if (parsed.success) {
      code = parsed.data.body;
      cause = parsed.data.attributes?.cause;
    }
  } catch {
    // Older collectors emit the failure code as plain text.
  }
  if (!Object.hasOwn(serviceFailures, code)) return { code: "service_operation_failed" };
  return cause && redactedCause.test(cause) ? { code, cause } : { code };
}

export function monitoringFailures(body: unknown) {
  return results
    .parse(body)
    .data.result.flatMap(({ stream, values }) =>
      values.map(([timestamp, line]) => ({ timestamp, service: stream.service, ...describeFailure(line) })),
    )
    .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
    .slice(0, 200);
}
