import { Text } from "@chakra-ui/react";
import { createExampleView, viewBackgrounds } from "../create-view";
import { createExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { exampleDefaults } from "../state-defaults";
import type { ExampleViewInput } from "../view-context";

const Status = (props: { input: ExampleViewInput }) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      height: "100%",
      paddingInline: "var(--pstdio-space-lg)",
      gap: "var(--pstdio-space-md)",
      justifyContent: "end",
    }}
  >
    <ExampleIcon name="CloudCheck" size={12} />
    <Text textStyle="paragraph/XS/regular">
      {props.input.resource?.type === "scribble.draft" ? "Draft" : "Saved locally"}
    </Text>
  </div>
);
export default createExampleView(
  Status,
  createExampleStore("scribble", exampleDefaults.scribble),
  viewBackgrounds.status,
);
