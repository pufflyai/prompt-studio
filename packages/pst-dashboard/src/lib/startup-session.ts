interface SessionActions {
  claim(code: string): Promise<string>;
  store(secret: string): void;
  checkExisting(): Promise<boolean>;
}

export const startBrowserSession = async (code: string | null, actions: SessionActions) => {
  if (code) {
    try {
      // Successful redemption already required a ready runtime. The server
      // authenticates the resulting session on every subsequent request.
      const secret = await actions.claim(code);
      if (secret) {
        actions.store(secret);
        return true;
      }
    } catch {
      // Expired links and blocked storage may still have a valid older session.
    }
  }
  return actions.checkExisting();
};
