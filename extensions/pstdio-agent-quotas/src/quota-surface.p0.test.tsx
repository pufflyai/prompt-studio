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

const renderPopover = (current?: ProviderQuotas, dashboard = false) =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <QuotaSurface
        dashboard={dashboard}
        onDashboardChange={() => {}}
        providers={providers}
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
