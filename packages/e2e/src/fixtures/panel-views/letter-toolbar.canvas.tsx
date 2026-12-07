import { Header } from "@pstdio/ui";
import { useState } from "react";
import { LetterToolbarControls } from "./letter-toolbar-controls";

export default {
  title: "UI V1/Product/Workbench/Panels/Mailbox header",
  description: "Custom webview controls use the shared components in both page and short tab headers.",
};
export const PageAndTabHeaders = () => {
  const [search, setSearch] = useState("");
  const [result, setResult] = useState("");
  return (
    <div className="pstdio-stack" style={{ width: "100%", minWidth: 0 }}>
      {(["main", "narrow"] as const).map((variant) => (
        <Header key={variant} variant={variant}>
          <span style={{ flexShrink: 0 }}>{variant === "main" ? "Mailbox / Letter A" : "Letter A"}</span>
          <div style={{ flex: 1, minWidth: 0, height: "100%" }}>
            <LetterToolbarControls
              search={search}
              onSearchChange={setSearch}
              resource="A"
              result={result}
              onReadContext={() => setResult("A")}
            />
          </div>
        </Header>
      ))}
    </div>
  );
};
