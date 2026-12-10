interface RuntimeConnection {
  baseUrl: string;
  token: string;
}

const connections = new Set<RuntimeConnection>();

/** A mounted dashboard owns one connection even when another window changes browser storage. */
export const retainRuntimeConnection = (connection: RuntimeConnection) => {
  const snapshot = { ...connection };
  connections.add(snapshot);
  return () => {
    connections.delete(snapshot);
  };
};

export const readRuntimeConnection = () => {
  const snapshot = [...connections].at(-1);
  return snapshot ? { ...snapshot } : undefined;
};
