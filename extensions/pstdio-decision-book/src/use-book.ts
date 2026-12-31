import { useEffect, useState } from "react";
import type { BookClient } from "./client";
import type { Decision } from "./decisions";
import type { BookData } from "./read";
import { changed } from "./records";
// Direct edits to the book file emit no event, so an open page checks for them.
export const CHECK_MS = 5000;
export const onScreen = () => !document.hidden && document.documentElement.clientWidth > 0;
export function useBook(client: BookClient) {
  const [data, setData] = useState<BookData>();
  const [query, setQuery] = useState({});
  const refresh = () => setQuery((current) => ({ ...current }));
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => client.events.subscribe(changed, () => setQuery((current) => ({ ...current }))), [client]);
  useEffect(() => {
    let active = true;
    void client.commands
      .read(query)
      .then((value) => {
        if (active) {
          setData(value);
          setError("");
        }
      })
      .catch((failure) => {
        if (active) setError(String(failure));
      });
    return () => {
      active = false;
    };
  }, [client, query]);
  const { workspaceId, bookDigest } = data ?? {};
  useEffect(() => {
    if (!workspaceId) return;
    let checking = false;
    const timer = setInterval(async () => {
      if (checking || !onScreen()) return;
      checking = true;
      const saved = await client.commands["book.digest"]({ workspaceId }).catch(() => undefined);
      checking = false;
      if (saved && saved.digest !== bookDigest) setQuery((current) => ({ ...current }));
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [client, workspaceId, bookDigest]);
  const request = async <T>(action: () => Promise<T>) => {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      refresh();
      return result;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      throw failure;
    } finally {
      setBusy(false);
    }
  };
  const run = (action: () => Promise<unknown>) => {
    void request(action).catch(() => {});
  };
  return {
    data,
    cacheDecision: (item: Decision) => {
      setData((current) => {
        if (current?.workspaceId !== item.workspaceId) return current;
        const prior = current.decisions.find((row) => row.id === item.id);
        if (prior && prior.history.length >= item.history.length) return current;
        const decisions = current.decisions.filter((row) => row.id !== item.id);
        return { ...current, decisions: [...decisions, item] };
      });
    },
    error,
    setError,
    warning,
    setWarning,
    busy,
    request,
    run,
    refresh,
  };
}
