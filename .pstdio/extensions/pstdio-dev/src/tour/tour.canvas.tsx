import { Button, Stack } from "@chakra-ui/react";
import { useState } from "react";
import example from "./example.json";
import { parseTour } from "./model";
import { PreviewTour } from "./preview-tour";

export default {
  title: "Extensions/Prompt Studio Dev/Preview tour",
  component: PreviewTour,
  description: "Finish the tour, try another control, then choose Restart tour to replay it.",
};

const tour = parseTour({
  ...example,
  steps: example.steps.map((step, index) => ({ ...step, view: undefined, target: `#step-${index}` })),
});
export const Setup = () => {
  const [open, setOpen] = useState(true);
  return (
    <Stack h="xl" direction="row" align="center" justify="space-between" w="2xl" p="lg" bg="bg">
      <Button id="step-2">Notifications</Button>
      <Button id="step-1">Enable Notifications</Button>
      <Button id="step-0" alignSelf="end">
        Dev tools
      </Button>
      {open ? (
        <PreviewTour tour={tour} onClose={() => setOpen(false)} />
      ) : (
        <Button onClick={() => setOpen(true)}>Restart tour</Button>
      )}
    </Stack>
  );
};
