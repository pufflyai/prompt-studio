import { Box } from "@chakra-ui/react";
import { Changelog } from "./changelog";

export default { title: "Product/Help/Changelog" };
export const Installed = () => (
  <Box w="xs">
    <Changelog
      version="0.46.0"
      entries={[
        {
          id: "planner",
          icon: "square-kanban",
          name: "Planner",
          version: "0.47.0",
          summary: "Keep your Timeline filters between visits.",
          date: "2026-11-02",
        },
        {
          id: "notes",
          icon: "notebook-pen",
          name: "Notes",
          version: "0.45.2",
          summary: "Create a note from the page menu.",
          date: "2026-10-28",
        },
      ]}
    />
  </Box>
);
