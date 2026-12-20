import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { QuotaSurface } from "./quota-surface";
import type { ProviderQuotas } from "./shared";

const providers: ProviderQuotas[] = ["Claude Code", "Codex", "Pi"].map((label, index) => ({
  id: label,
  label,
  short: label,
  status: "available",
  checkedAt: new Date().toISOString(),
  limits: [{ id: "weekly", label: "Weekly", remainingPercent: 50 + index }],
}));

const renderPopover = (
  current?: ProviderQuotas,
  dashboard = false,
  report: { providers?: ProviderQuotas[]; error?: string; unavailable?: boolean } = { providers },
) =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <QuotaSurface
        dashboard={dashboard}
        onDashboardChange={() => {}}
        {...report}
        current={current}
        now={Date.now()}
        onDismissError={() => {}}
      />
    </ChakraProvider>,
  );

test("all readings open expanded with the current harness first and the rest in catalog order", () => {
  const markup = renderPopover(providers[1]);
  expect(markup.match(/aria-valuenow="\d+"/g)).toEqual([
    'aria-valuenow="51"',
    'aria-valuenow="50"',
    'aria-valuenow="52"',
  ]);
  expect(markup.match(/aria-expanded="true"/g)).toHaveLength(3);
  expect(markup).toContain('aria-label="Show quota dashboard"');
  expect(markup).not.toContain("chevron");
  expect(markup).not.toContain("Expand dashboard");
});

test("only an over-limit forecast adds an on-track message, without a severity badge", () => {
  const checkedAt = new Date().toISOString();
  const provider = {
    ...providers[0]!,
    checkedAt,
    limits: [40, 75].map((remainingPercent) => ({
      id: String(remainingPercent),
      label: "Session",
      remainingPercent,
      windowMinutes: 60,
      resetsAt: new Date(Date.parse(checkedAt) + 30 * 60_000).toISOString(),
    })),
  };
  const markup = renderPopover(provider, false, { providers: [provider] });
  expect(markup.match(/On track for [^<]+/g)).toEqual(["On track for 120% usage"]);
  expect(markup).not.toContain("At risk");
  expect(renderPopover(provider, true, { providers: [provider] })).not.toContain("On track for");
});

test("a stale selection cannot insert a disabled harness or hide the catalog", () => {
  const markup = renderPopover({ ...providers[0]!, id: "disabled" });
  expect(markup.match(/aria-valuenow="\d+"/g)).toEqual([
    'aria-valuenow="50"',
    'aria-valuenow="51"',
    'aria-valuenow="52"',
  ]);
});

test("the dashboard shows a history for every harness together", () => {
  const markup = renderPopover(providers[1], true);
  expect(markup.match(/quota history, percentage used/g)).toHaveLength(3);
  expect(markup).toContain('aria-pressed="true"');
});

test("the first pending overview shows loading before the host sends its first snapshot", () => {
  expect(renderPopover(undefined, false, {})).toContain('aria-busy="true"');
});

test("dismissing a failed read waits for a successful overview before reporting an empty catalog", () => {
  expect(renderPopover(undefined, false, { error: "Offline" })).toContain('role="alert"');
  expect(renderPopover(undefined, false, { unavailable: true })).toContain('aria-busy="false"');

  expect(renderPopover(undefined, false, { providers: [] })).not.toContain('role="status"');
  expect(renderPopover()).toContain('role="progressbar"');
});
