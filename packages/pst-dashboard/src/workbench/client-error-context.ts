import { createContext } from "react";

type Reporter = (error: unknown, view?: { extensionId: string; id: string }) => void;
export const ClientErrorContext = createContext<Reporter>(() => {});
