import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { MeterReadout } from "./meter-readout";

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
