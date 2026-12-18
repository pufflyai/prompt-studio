import { ChakraProvider, installPrismGlobal, psTheme } from "@pstdio/ui";
import { createRoot } from "react-dom/client";
import "@pstdio/ui/style.css";

await installPrismGlobal();
const fixture = new URLSearchParams(location.search).get("fixture");
const { view: View, Decorator } =
  fixture === "page-return"
    ? await import("../src/workbench/canvases/compiled-fixtures/page-return.canvas").then(({ PageReturn }) => ({
        view: PageReturn,
        Decorator: (Story: typeof PageReturn) => <Story />,
      }))
    : await import("../src/workbench/canvases/compiled-fixtures/tree-compiled-projection.canvas").then(
        ({ default: { component, decorators } }) => ({ view: component, Decorator: decorators[0]! }),
      );

createRoot(document.getElementById("root")!).render(<ChakraProvider value={psTheme}>{Decorator(View)}</ChakraProvider>);
