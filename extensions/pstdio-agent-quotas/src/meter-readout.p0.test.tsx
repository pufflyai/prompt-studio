import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { MeterReadout } from "./meter-readout";

test("the meter marks the last reading after a failed refresh without raising live warnings", () => {
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <MeterReadout
        provider={{
          id: "harness",
          label: "Harness",
          short: "Harness",
          checkedAt: new Date().toISOString(),
          lastSuccessfulAt: new Date(Date.now() - 120_000).toISOString(),
          status: "unavailable",
          limits: [
            {
              id: "five_hour",
              label: "5h",
              remainingPercent: 0,
              resetsAt: new Date(Date.now() - 60_000).toISOString(),
            },
            { id: "seven_day", label: "Quota", remainingPercent: 2 },
          ],
        }}
      />
    </ChakraProvider>,
  );
  expect(markup).toContain("wk 2%");
  expect(markup).toContain("5h 0%");
  expect(markup).toContain("Last updated");
  expect(markup).not.toContain("At risk");
});

test("after a reset the meter never substitutes a model-specific balance for the account", () => {
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <MeterReadout
        provider={{
          id: "harness",
          label: "Harness",
          short: "Harness",
          checkedAt: new Date().toISOString(),
          lastSuccessfulAt: new Date(Date.now() - 120_000).toISOString(),
          status: "unavailable",
          limits: [
            {
              id: "seven_day",
              label: "Weekly",
              remainingPercent: 5,
              resetsAt: new Date(Date.now() - 60_000).toISOString(),
            },
            { id: "seven_day_sonnet", label: "Sonnet weekly", remainingPercent: 72 },
          ],
        }}
      />
    </ChakraProvider>,
  );
  expect(markup).not.toContain(">72%<");
  expect(markup).toContain("wk 5%");
});

test.each([
  { limit: "five_hour", present: "5h 72%", absent: "wk –" },
  { limit: "seven_day", present: "wk 72%", absent: "5h –" },
])("the meter shows only the measured quota window ($limit)", ({ limit, present, absent }) => {
  const markup = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <MeterReadout
        provider={{
          id: "harness",
          label: "Harness",
          short: "Harness",
          icon: "terminal",
          checkedAt: "2026-12-01T00:00:00.000Z",
          status: "available",
          limits: [{ id: limit, label: "Quota", remainingPercent: 72 }],
        }}
      />
    </ChakraProvider>,
  );
  expect(markup).toContain(present);
  expect(markup).not.toContain(absent);
});
