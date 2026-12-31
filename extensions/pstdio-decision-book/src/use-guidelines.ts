import { useEffect, useState } from "react";
import type { BookClient } from "./client";
import type { Guideline } from "./guidelines";
import { CHECK_MS, onScreen } from "./use-book";

// Guides are edited as files, so an open page reads them again now and then.
export function useGuidelines(client: BookClient) {
  const [state, setState] = useState<{ guides?: Guideline[]; error?: string }>({});
  useEffect(() => {
    let active = true;
    let checking = false;
    const load = async () => {
      if (checking) return;
      checking = true;
      const next = await client.commands.guidelines({}).then(
        (guides) => ({ guides }),
        (failure) => ({ error: String(failure) }),
      );
      checking = false;
      if (active) setState((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    void load();
    const timer = setInterval(() => {
      if (onScreen()) void load();
    }, CHECK_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client]);
  return state;
}
