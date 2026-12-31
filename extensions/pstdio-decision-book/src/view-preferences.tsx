import { Text } from "@chakra-ui/react";
import { type HostStorage, HostStorageProvider } from "@pstdio/ui";
import { type ReactNode, useEffect, useState } from "react";
import type { BookClient } from "./client";
import type { DecisionView } from "./decisions";

type Preferences = Pick<BookClient["preferences"], "get" | "set">;

// The collection store reads synchronously. Load its snapshot before mounting, then serialize writes.
export async function viewStorage(
  preferences: Preferences,
  workspaceId: string,
  view: DecisionView,
  warn: () => void,
  chapter?: number,
): Promise<HostStorage> {
  const name = `decisionBook.${view.toLowerCase()}.${chapter ?? "all"}`;
  const scope = { scope: "workspace", scopeId: workspaceId } as const;
  const saved = await preferences.get(name, scope);
  const values = new Map<string, string>();
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const [key, value] of Object.entries(saved)) {
      if (typeof value === "string") {
        values.set(key, value);
      }
    }
  }

  let pending = Promise.resolve();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (values.get(key) === value) {
        return;
      }

      values.set(key, value);
      const snapshot = Object.fromEntries(values);
      pending = pending.then(async () => {
        await preferences.set(name, snapshot, scope);
      }).catch(warn);
    },
  };
}

interface Props {
  preferences: Preferences;
  workspaceId: string;
  view: DecisionView;
  chapter?: number;
  children: ReactNode;
}

export function SavedBookView(props: Props) {
  const { preferences, workspaceId, view, chapter, children } = props;
  const [storage, setStorage] = useState<HostStorage>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const warn = () => {
      if (active) {
        setFailed(true);
      }
    };
    void viewStorage(preferences, workspaceId, view, warn, chapter).then((value) => {
      if (active) {
        setStorage(value);
      }
    }, warn);
    return () => {
      active = false;
    };
  }, [preferences, workspaceId, view, chapter]);

  if (!storage && !failed) {
    return <Text p="md">Loading view…</Text>;
  }

  return (
    <HostStorageProvider storage={storage}>
      {failed && <Text color="fg.warning" px="md">View settings could not be saved or restored.</Text>}
      {children}
    </HostStorageProvider>
  );
}
