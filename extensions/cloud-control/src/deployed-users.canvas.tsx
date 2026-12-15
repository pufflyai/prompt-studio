import { ChakraProvider, Stack } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { UsersTable } from "./deployed-users-table";

export default { title: "Cloud Control/Users" };
export function Users() {
  return (
    <ChakraProvider value={psTheme}>
      <Stack h="3xl">
        <UsersTable
          locale="en"
          t={(_, label) => label}
          rows={[
            {
              id: "f7afdd3d-60be-4bdb-b8a0-c4bd904792b2",
              provider: "Google",
              email: "alex@example.com",
              state: "active",
              createdAt: "2026-03-01T10:00:00Z",
              lastSeenAt: "2026-12-11T12:00:00Z",
            },
            {
              id: "77637db2-2c39-48d9-b16e-260c165cf8a8",
              provider: "Microsoft",
              email: null,
              state: "disabled",
              createdAt: null,
              lastSeenAt: null,
            },
          ]}
        />
      </Stack>
    </ChakraProvider>
  );
}
