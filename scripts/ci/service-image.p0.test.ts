import { expect, test } from "bun:test";
import { serviceIndex } from "./service-image";

const tag = "ghcr.io/pufflyai/prompt-studio/relay:1.0.0";
const digest = `sha256:${"a".repeat(64)}`;
const descriptor = {
  mediaType: "application/vnd.oci.image.index.v1+json",
  digest,
  annotations: { "io.containerd.image.name": tag },
};

test("a service archive binds one immutable platform index to its release tag", () => {
  expect(serviceIndex([descriptor], "relay")).toEqual({ tag, digest });
  expect(() => serviceIndex([descriptor, descriptor], "relay")).toThrow();
  expect(() => serviceIndex([descriptor], "account-manager")).toThrow();
  expect(() =>
    serviceIndex([{ ...descriptor, mediaType: "application/vnd.oci.image.manifest.v1+json" }], "relay"),
  ).toThrow();
});
