import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "@/theme";
import { Activity } from ".";

const render = (count: number) =>
  renderToString(
    <ChakraProvider value={psTheme}>
      <Activity.Comment
        actor={{ name: "Supervisor" }}
        resources={
          <Activity.Resources
            label="Work"
            moreLabel={(count) => `${count} hidden`}
            resources={Array.from({ length: count }, (_, index) => ({
              id: String(index),
              label: `PS-${index}`,
              icon: "ticket",
              kind: "Ticket",
            }))}
            onSelect={() => undefined}
          />
        }
      >
        <p>Work is ready.</p>
      </Activity.Comment>
    </ChakraProvider>,
  );
const names = (html: string) => [...html.matchAll(/<button[^>]*aria-label="(Ticket: [^"]*)"/g)].map(([, name]) => name);

test("a comment lists its linked resources as named buttons after its message", () => {
  const html = render(2);
  expect(names(html)).toEqual(["Ticket: PS-0", "Ticket: PS-1"]);
  expect(html.indexOf("Work is ready.")).toBeLessThan(html.indexOf("Ticket: PS-0"));
  expect(html).toContain('aria-label="Work"');
});

test("extra linked resources collapse only when more than one would be hidden", () => {
  expect(names(render(5))).toHaveLength(5);
  const html = render(7);
  expect(names(html)).toHaveLength(4);
  expect(html).toContain("3 hidden");
  expect(render(0)).not.toContain('aria-label="Work"');
});
