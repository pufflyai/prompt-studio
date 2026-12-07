import { createRoot } from "react-dom/client";
import { Workbench } from "../../ui-core/examples/gallery/workbench.canvas";

const mode = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
createRoot(document.getElementById("root")!).render(Workbench.render({}, { args: {}, theme: { id: mode, mode } }));
