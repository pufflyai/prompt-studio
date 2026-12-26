import { Button, HStack, Stack } from "@chakra-ui/react";
import { useState } from "react";

export default { title: "Proposals/PS-1662 Cloud sign-in" };

export function CloudProviders() {
  const [githubOnly, setGithubOnly] = useState(true);
  const [attempt, setAttempt] = useState("");
  return (
    <Stack align="start">
      <Button variant="ghost" onClick={() => setGithubOnly(!githubOnly)}>
        {githubOnly ? "Show all providers" : "Show GitHub only"}
      </Button>
      <HStack flexWrap="wrap">
        {attempt ? (
          <Button onClick={() => setAttempt("")}>Cancel sign-in</Button>
        ) : (
          (githubOnly ? ["GitHub"] : ["Google", "Microsoft", "GitHub"]).map((label) => (
            <Button key={label} variant="outline" onClick={() => setAttempt(label)}>
              Sign in with {label}
            </Button>
          ))
        )}
      </HStack>
    </Stack>
  );
}
