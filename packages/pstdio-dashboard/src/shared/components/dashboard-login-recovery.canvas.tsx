import { Button } from "@chakra-ui/react";
import { useState } from "react";
import { DashboardLoginRecovery } from "./dashboard-login-recovery";

export default {
  title: "Patterns/Desktop login recovery",
  description: "PS-1478: keep the previous owner until required cleanup succeeds; Retry never reloads the document.",
};
export const RetryRequiredCleanup = () => {
  const [fail, setFail] = useState(true);
  return (
    <>
      <Button onClick={() => setFail((value) => !value)}>Cleanup {fail ? "fails" : "succeeds"}</Button>
      <DashboardLoginRecovery
        retry={async () => {
          if (fail) throw new Error("Synthetic cleanup failure");
        }}
      />
    </>
  );
};
