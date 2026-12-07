import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WindowTabs } from "./window-tabs";

test("a project that cannot close still has a selectable tab without a close control", () => {
  const html = renderToStaticMarkup(
    <WindowTabs
      aria-label="Projects"
      tabs={[
        { id: "a", label: "Active" },
        { id: "b", label: "Other", closable: false },
      ]}
      selectedId="a"
      onSelect={() => {}}
      onClose={() => {}}
    />,
  );
  expect(html).toContain('aria-label="Close Active"');
  expect(html).toContain('aria-label="Other"');
  expect(html).not.toContain('aria-label="Close Other"');
});
