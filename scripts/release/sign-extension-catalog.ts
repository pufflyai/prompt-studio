import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { catalogPayload, catalogTrust, signedCatalogBytes, verifySignedCatalog } from "pstdio-extensions/distribution";

export const catalogCommand = (args: string[]) => {
  const [command, first, second, third, fourth] = args;
  if (command === "keygen" && first && second && args.length === 3) {
    const pair = generateKeyPairSync("ed25519");
    writeFileSync(first, pair.privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 });
    try {
      writeFileSync(second, pair.publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
    } catch (error) {
      unlinkSync(first);
      throw error;
    }
    return;
  }
  if (command === "sign" && first && second && third && fourth && args.length === 5) {
    const bytes = readFileSync(third);
    catalogPayload(bytes);
    const key = createPrivateKey(readFileSync(second));
    if (key.asymmetricKeyType !== "ed25519") throw new Error("Expected an Ed25519 signing key.");
    const signature = sign(null, signedCatalogBytes(bytes), key).toString("base64");
    writeFileSync(fourth, JSON.stringify({ version: 1, keyId: first, payload: bytes.toString("base64"), signature }), {
      flag: "wx",
    });
    return;
  }
  if (command === "verify" && first && second && third && args.length === 4) {
    if (!isAbsolute(first)) throw new Error("Use an absolute trust-file path.");
    const trust = catalogTrust(readFileSync(first, "utf8"), second);
    verifySignedCatalog(readFileSync(third, "utf8"), trust);
    return;
  }
  throw new Error("Expected keygen PRIVATE PUBLIC, sign KEY_ID PRIVATE PAYLOAD OUTPUT, or verify TRUST URL ENVELOPE.");
};

if (import.meta.main) {
  try {
    catalogCommand(process.argv.slice(2));
  } catch {
    console.error(
      "Catalog command failed. Check arguments, key type, trust configuration, file permissions and catalog validity.",
    );
    process.exitCode = 1;
  }
}
