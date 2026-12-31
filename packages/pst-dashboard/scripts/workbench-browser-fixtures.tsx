import { ChakraProvider, installPrismGlobal, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import "@pstdio/ui/style.css";

await installPrismGlobal();
const fixture = new URLSearchParams(location.search).get("fixture");
const View =
  fixture === "page-return"
    ? (await import("../src/workbench/canvases/compiled-fixtures/page-return.fixture")).PageReturn
    : (await import("../src/workbench/canvases/compiled-fixtures/tree-compiled-projection.fixture")).CompiledHistory;

createRoot(document.getElementById("root")!).render(
  <ChakraProvider value={psTheme}>
    <View />
  </ChakraProvider>,
);
