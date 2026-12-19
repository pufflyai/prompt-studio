import { relative, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { junitCases } from "./bun-test-evidence";

interface ExpectedCase {
  file: string;
  name: string;
  failureMessageIncludes?: string[];
  failureTimeoutMs?: number;
}
interface ReportedCase {
  file: string;
  title: string;
  outcome: string;
  errorMessages?: string[];
}
const matchesTitle = (title: string, name: string) => title === name || title.endsWith(` > ${name}`);
const matchesCase = (actual: ReportedCase, expected: ExpectedCase) =>
  actual.file.replaceAll("\\", "/") === expected.file && matchesTitle(actual.title, expected.name);

const detailedFailureMessages = (messages: string[] = []) => {
  const plain = messages.map((message) => stripVTControlCharacters(message).trim());
  // Playwright reports a timeout summary alongside its detailed locator error. Ignore
  // only that redundant summary; the matching detail and every other error must qualify.
  return plain.filter(
    (message) =>
      !/^Test timeout of \d+ms exceeded\.$/.test(message) ||
      !plain.some((detail) => detail !== message && detail.includes(message)),
  );
};

// A case may carry several entries, one per owned failure signature on the same platform.
const distinctCases = (expected: ExpectedCase[]) => [
  ...new Map(expected.map((entry) => [`${entry.file}:${entry.name}`, entry])).values(),
];

const matchesSignature = (messages: string[], entry: ExpectedCase) => {
  const { failureMessageIncludes: signature, failureTimeoutMs } = entry;
  if (failureTimeoutMs !== undefined) {
    // At the case deadline Playwright closes the page and reports the pending click separately.
    // Require both errors in order. A bare timeout or any additional error still blocks.
    if (!signature?.length) return false;
    return (
      messages.length === 2 &&
      messages[0] === `Test timeout of ${failureTimeoutMs}ms exceeded.` &&
      signature.every((text) => messages[1]!.includes(text))
    );
  }
  return (
    !signature ||
    (signature.length > 0 &&
      messages.length > 0 &&
      messages.every((message) => signature.every((text) => message.includes(text))))
  );
};

export const verifyBunQuarantineCases = (reported: ReportedCase[], expected: ExpectedCase[]) => {
  let failures = 0;
  const cases = distinctCases(expected);
  for (const entry of cases) {
    const found = reported.filter((actual) => matchesCase(actual, entry));
    if (found.length !== 1 || !["success", "failure"].includes(found[0]!.outcome))
      throw new Error(`Quarantine case must execute exactly once: ${entry.file}: ${entry.name}`);
    const actual = found[0]!;
    if (actual.outcome === "failure") {
      const messages = detailedFailureMessages(actual.errorMessages);
      const signatures = expected.filter((candidate) => candidate.file === entry.file && candidate.name === entry.name);
      if (!signatures.some((signature) => matchesSignature(messages, signature)))
        throw new Error(`Unexpected quarantine failure: ${entry.file}: ${entry.name}`);
      failures++;
    }
  }
  if (reported.some((actual) => actual.outcome !== "skipped" && !expected.some((entry) => matchesCase(actual, entry))))
    throw new Error("Unexpected quarantine execution");
  return { executed: cases.length, failures };
};

export const verifyQuarantineReport = (xml: string, expected: ExpectedCase[], root: string, cwd: string) => {
  if (!xml.includes("</testsuites>")) throw new Error("Incomplete quarantine XML");
  const summary = xml.match(/<testsuites\b[^>]*>/)?.[0] ?? "";
  if (Number(summary.match(/\berrors="(\d+)"/)?.[1] ?? 0) > 0) throw new Error("Quarantine setup or teardown failed");
  const reported = junitCases(xml).map((entry) => ({
    ...entry,
    file: relative(root, resolve(cwd, entry.file)).replaceAll("\\", "/"),
  }));
  return verifyBunQuarantineCases(reported, expected);
};

export const assertStableQuarantineExclusions = (
  reported: ReportedCase[],
  expected: ExpectedCase[],
  requireReport = false,
) => {
  for (const entry of expected) {
    const matches = reported.filter((actual) => matchesTitle(actual.title, entry.name));
    if (
      matches.some((actual) => !matchesCase(actual, entry) || actual.outcome !== "skipped") ||
      matches.length > 1 ||
      (requireReport && matches.length === 0)
    )
      throw new Error(`Ambiguous or bypassed quarantine: ${entry.file}: ${entry.name}`);
  }
};

interface BrowserSuite {
  suites?: BrowserSuite[];
  specs?: {
    title: string;
    file: string;
    tests: { results: { status: string; error?: { message?: string }; errors?: { message?: string }[] }[] }[];
  }[];
}
export const verifyPlaywrightQuarantineReport = (
  report: { config: { rootDir: string }; suites: BrowserSuite[]; errors?: unknown[] },
  expected: ExpectedCase[],
  root: string,
) => {
  const specs = (suites: BrowserSuite[]): NonNullable<BrowserSuite["specs"]> =>
    suites.flatMap((suite) => [...(suite.specs ?? []), ...specs(suite.suites ?? [])]);
  if (report.errors?.length) throw new Error("Incomplete browser quarantine report");
  const found = specs(report.suites);
  if (found.length !== distinctCases(expected).length) throw new Error("Incomplete browser quarantine report");
  const records = found.map((entry) => {
    const results = entry.tests.flatMap((test) => test.results);
    if (results.length !== 1 || !["passed", "failed", "timedOut"].includes(results[0]!.status))
      throw new Error(`Quarantine case must execute exactly once: ${entry.title}`);
    const result = results[0]!;
    const errors = result.errors?.length ? result.errors : [result.error];
    return {
      file: relative(root, resolve(report.config.rootDir, entry.file)).replaceAll("\\", "/"),
      title: entry.title,
      outcome: results[0]!.status === "passed" ? "success" : "failure",
      errorMessages: errors.map((error) => error?.message ?? "Unknown Playwright case error"),
    };
  });
  return verifyBunQuarantineCases(records, expected);
};

interface QuarantineIdentity {
  sourceSha: string;
  policyDigest: string;
  platform: string;
  arch: string;
}
export const verifyQuarantineAttempt = (
  attempt: QuarantineIdentity & { token: string },
  identity: QuarantineIdentity,
  token: unknown,
) => {
  if (
    !attempt.token ||
    attempt.token !== token ||
    attempt.sourceSha !== identity.sourceSha ||
    attempt.policyDigest !== identity.policyDigest ||
    attempt.platform !== identity.platform ||
    attempt.arch !== identity.arch
  )
    throw new Error("Stale or mismatched quarantine attempt");
};
