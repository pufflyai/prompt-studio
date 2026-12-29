import { expect, it } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "@/theme";
import { CollectionViewTabs } from "./collection-view-tabs";

const render = (titles: string[]) =>
  renderToString(
    <ChakraProvider value={psTheme}>
      <CollectionViewTabs
        views={titles.map((title) => ({ id: title, title, settings: {}, sorts: [], builtIn: false }))}
        activeViewId={titles[0]!}
        dirty={false}
        busy={false}
        state={{ settings: {}, sorts: [] }}
        onActivate={() => {}}
        run={() => {}}
        createView={async () => {}}
      />
    </ChakraProvider>,
  );

it("shows view tabs once there is more than one view to choose from", () => {
  expect(render(["All"])).not.toContain('role="tab"');
  expect(render(["All"])).toContain('aria-label="Add view"');
  expect(render(["All", "Mine"]).match(/role="tab"/g)).toHaveLength(2);
});
