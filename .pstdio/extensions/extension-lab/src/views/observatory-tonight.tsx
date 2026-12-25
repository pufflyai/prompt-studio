import { createReactView } from "@pstdio/sdk/extensions/react";
import { ObservatoryRoot } from "../observatory/observatory-root";
import type { ExampleProps } from "../view-context";

export default createReactView<ExampleProps>(ObservatoryRoot);
