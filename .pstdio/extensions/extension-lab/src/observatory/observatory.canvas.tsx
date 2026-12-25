import { Box } from "@chakra-ui/react";
import { ExampleAppFrame, Region } from "../apps/example-app-frame";
import { defaultPlans, plannedTargets } from "./data";
import { SkyBoard } from "./sky-board";
import { TargetDetail } from "./target-detail";

export default {
  title: "Product/Extension Lab/Observatory",
  description: "The two custom React views of the Observatory demo, with its sample data.",
};

const targets = plannedTargets({ plans: defaultPlans });

export const Sky = () => (
  <ExampleAppFrame name="observatory" gridTemplateAreas={'"main"'}>
    {({ host }) => (
      <Region area="main">
        <Box h="full">
          <SkyBoard host={host.bridge} targets={targets} />
        </Box>
      </Region>
    )}
  </ExampleAppFrame>
);

export const Target = () => (
  <ExampleAppFrame name="observatory" h="560px" gridTemplateAreas={'"main"'}>
    {() => (
      <Region area="main">
        <TargetDetail target={targets.find(({ status }) => status === "imaging")!} />
      </Region>
    )}
  </ExampleAppFrame>
);
