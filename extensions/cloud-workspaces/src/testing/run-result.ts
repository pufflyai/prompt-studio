import { RESULT_MARKER, type RunResult } from "../../runtime/protocol";
import type { RunCollectionDeps, RunRecord, RunSummary } from "./runs";

export interface Receipt {
  phase?: string;
  finalizationBasis?: string;
  finalizedAt?: string | null;
  cancel?: { cancelId: string } | null;
  acceptance: { execution: Record<string, unknown> };
  outcome?: { status?: string; finalResponse?: string } | null;
}

function readRunnerResult(line: string | undefined) {
  if (!line) return null;
  try {
    const result = JSON.parse(line.slice(RESULT_MARKER.length)) as RunResult | null;
    if (
      result &&
      (result.exitCode === null || Number.isInteger(result.exitCode)) &&
      Number.isFinite(result.durationMs) &&
      typeof result.timedOut === "boolean" &&
      (result.error === undefined || typeof result.error === "string")
    )
      return result;
  } catch {
    // The receipt is final even when the runner supplied an incomplete result.
  }
  return null;
}
// A minified bundle or a single terminal line can be larger than an entire storage record.
function utf8Suffix(text: string, limit: number) {
  const bytes = Buffer.from(text.slice(-limit));
  let start = Math.max(bytes.length - limit, 0);
  while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start++;
  return bytes.toString("utf8", start);
}

export const runLogTail = (text: string) =>
  utf8Suffix(text, 16 * 1024)
    .split("\n")
    .slice(-60)
    .join("\n");
export const runError = (reason: string) => utf8Suffix(reason, 4 * 1024);

const logs = (runId: string) => `logs/${runId}.log`;
export function timeoutSummary(record: RunRecord) {
  return {
    runId: record.runId,
    environmentId: record.environmentId,
    status: "timed_out",
    exitCode: null,
    durationMs: Date.now() - Date.parse(record.startedAt),
    logPath: null,
    tail: "",
    error: "The remote runner did not return a final receipt before the run deadline.",
  } satisfies RunSummary;
}

export function receiptSummary(record: RunRecord, receipt: Receipt): RunSummary {
  const response = receipt.outcome?.finalResponse ?? "";
  const line = response.split("\n").find((text) => text.startsWith(RESULT_MARKER));
  const result = readRunnerResult(line);
  const base = {
    runId: record.runId,
    environmentId: record.environmentId,
    exitCode: result?.exitCode ?? null,
    durationMs: result?.durationMs ?? Date.now() - Date.parse(record.startedAt),
    logPath: null,
    tail: "",
  };
  if (receipt.outcome?.status === "canceled") return { ...base, status: "canceled" };
  if (!result) {
    const details = [receipt.outcome?.status, receipt.phase, receipt.finalizationBasis].filter(Boolean).join(", ");
    const missing = `The controller finalized the request without a runner result${details ? ` (${details})` : ""}.`;
    return {
      ...base,
      status: "error",
      error: line ? "The runner returned an invalid result." : runError(response || missing),
    };
  }
  if (result.error) return { ...base, status: "error", error: runError(result.error) };
  if (result.timedOut) return { ...base, status: "timed_out" };
  return { ...base, status: result.exitCode === 0 ? "passed" : "failed" };
}

export async function summarize(
  deps: RunCollectionDeps,
  record: RunRecord,
  receipt: Receipt,
  signal?: AbortSignal,
  retryTransient = false,
): Promise<RunSummary> {
  const summary = receiptSummary(record, receipt);
  return { ...summary, ...(await collectLog(deps, record.runId, signal, retryTransient)) };
}

export async function collectLog(
  deps: Pick<RunCollectionDeps, "storage" | "saveLog">,
  runId: string,
  signal?: AbortSignal,
  retryTransient = false,
) {
  const log = await deps.storage.download(logs(runId), { signal, retryTransient });
  const text = log ? new TextDecoder().decode(log) : "";
  return {
    logPath: log ? await deps.saveLog(runId, text) : null,
    tail: runLogTail(text),
  };
}
