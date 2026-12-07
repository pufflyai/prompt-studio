import "@ui-sdk/core/web.css";

import { defineExtensionView } from "@pstdio/sdk/extensions";
import { createRoot } from "react-dom/client";
import { type PreviewProps, PreviewRoot } from "./preview";

export default defineExtensionView<PreviewProps>({
  render({ mount, host, propsStore }) {
    const root = createRoot(mount);
    root.render(<PreviewRoot host={host} propsStore={propsStore} />);
    return () => root.unmount();
  },
});
