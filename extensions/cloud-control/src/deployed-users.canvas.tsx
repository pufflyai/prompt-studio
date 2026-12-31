import { ChakraProvider, Stack } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { UsersTable } from "./deployed-users-table";

export default { title: "Extensions/Cloud Control/Users" };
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
              avatarUrl: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#bbd9f9"/><circle cx="16" cy="33" r="13" fill="#4351aa"/><circle cx="16" cy="13" r="8" fill="#c77d52"/><path d="M8 16C4 0 26 0 24 13Q18 13 14 9L8 16" fill="#302536"/><path d="M14 17q2 2 4 0" fill="none" stroke="#57382d"/><path d="M13 13v2m6-2v2" stroke="#302536" stroke-width="1.5"/></svg>')}`,
              state: "active",
              createdAt: "2026-03-01T10:00:00Z",
              lastSeenAt: "2026-12-11T12:00:00Z",
            },
            {
              id: "77637db2-2c39-48d9-b16e-260c165cf8a8",
              provider: "Microsoft",
              email: "sam.lee@example.com",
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
