import { expect, test } from "bun:test";
import { ChakraProvider, LocaleProvider } from "@chakra-ui/react";
import { useState } from "react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { SegmentedControl } from "./segmented-control";

const options = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

const Control = (props: { dir?: "ltr" | "rtl"; disabled?: boolean; changes: string[] }) => {
  const { dir = "ltr", disabled, changes } = props;
  const [value, setValue] = useState("week");
  return (
    <ChakraProvider value={psTheme}>
      <LocaleProvider locale={dir === "rtl" ? "ar" : "en"}>
        <SegmentedControl
          aria-label="Range"
          options={options}
          value={value}
          disabled={disabled}
          onValueChange={(next) => {
            changes.push(next);
            setValue(next);
          }}
        />
      </LocaleProvider>
    </ChakraProvider>
  );
};

test("a segmented control is one Tab stop whose arrows, Home and End choose and focus an option", async () => {
  const changes: string[] = [];
  const view = await renderWithFocus(<Control changes={changes} />);
  try {
    expect(view.byRole("radiogroup")).toHaveLength(1);
    expect(view.tabStops("radio")).toEqual(["Week"]);

    await view.press("Week", "ArrowRight");
    expect(changes).toEqual(["month"]);
    expect(view.tabStops("radio")).toEqual(["Month"]);

    await view.press("Month", "ArrowRight");
    expect(changes.at(-1)).toBe("day");
    await view.press("Day", "End");
    expect(changes.at(-1)).toBe("month");
    await view.press("Month", "Home");
    expect(changes.at(-1)).toBe("day");
    expect(view.byRole("radio").map((radio) => radio.props["aria-checked"])).toEqual([true, false, false]);
  } finally {
    await view.unmount();
  }
});

test("a segmented control follows the reading direction for Left and Right", async () => {
  const changes: string[] = [];
  const view = await renderWithFocus(<Control dir="rtl" changes={changes} />);
  try {
    await view.press("Week", "ArrowRight");
    expect(changes).toEqual(["day"]);
    await view.press("Day", "ArrowLeft");
    expect(changes).toEqual(["day", "week"]);
  } finally {
    await view.unmount();
  }
});

test("a disabled segmented control ignores navigation keys", async () => {
  const changes: string[] = [];
  const view = await renderWithFocus(<Control disabled changes={changes} />);
  try {
    await view.press("Week", "ArrowRight");
    expect(changes).toEqual([]);
    expect(view.tabStops("radio")).toEqual([]);
  } finally {
    await view.unmount();
  }
});
