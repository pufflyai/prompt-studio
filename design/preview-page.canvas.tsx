import { useState } from "react";
import { previewPage, reasons } from "../services/account-manager/src/preview-page";

export default { title: "Account Manager/Preview errors" };

export function PreviewErrors() {
  const [reason, setReason] = useState(reasons.denied);
  const [signedIn, setSignedIn] = useState(true);
  return (
    <>
      <label>
        Reason
        <select value={reason} onChange={(event) => setReason(event.target.value)}>
          {Object.entries(reasons).map(([key, text]) => (
            <option key={key} value={text}>
              {key}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={signedIn} onChange={() => setSignedIn(!signedIn)} /> Signed in
      </label>
      <iframe
        title="Preview error"
        sandbox=""
        width="100%"
        height="300"
        srcDoc={previewPage(reason, signedIn ? "alex@example.test (Google)" : null, ["google"], "")}
      />
    </>
  );
}
