import { Button } from "@chakra-ui/react";
import { useState } from "react";
import { PlannerReadError } from "./planner-read-error";

export default { title: "Extensions/Project Planner/Read recovery" };
export const Recovery = () => {
  const [error, setError] = useState<Error | undefined>(() => new Error("Planner could not refresh this project."));
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        position: "relative",
        padding: "var(--pstdio-space-xl)",
        gap: "var(--pstdio-space-xl)",
      }}
    >
      <PlannerReadError error={error} retry={() => setError(undefined)} />
      <p>Loaded timeline and selection remain available.</p>
      <Button onClick={() => setError(new Error("Planner could not refresh this project."))}>
        Simulate failed refresh
      </Button>
    </div>
  );
};
