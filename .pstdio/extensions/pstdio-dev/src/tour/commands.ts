import { defineCommand } from "@pstdio/sdk/extensions";
import { readTour } from "./model";

export const tourCommand = defineCommand({
  id: "tour.read",
  title: "Read the preview tour",
  cli: true,
  readOnly: true,
  run: () => readTour(),
});
