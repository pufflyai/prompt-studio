import { expect, test } from "bun:test";
import { nativeBytecodeFlags } from "./build-targets";

test("the Linux x64 and Apple Silicon sidecars compile bytecode only on matching builders", () => {
  const bytecode = ["--bytecode", "--format=esm"];
  expect(nativeBytecodeFlags("bun-linux-x64", "linux", "x64")).toEqual(bytecode);
  expect(nativeBytecodeFlags("bun-darwin-arm64", "darwin", "arm64")).toEqual(bytecode);
  expect(nativeBytecodeFlags("bun-linux-x64", "darwin", "x64")).toEqual([]);
  expect(nativeBytecodeFlags("bun-linux-x64", "linux", "arm64")).toEqual([]);
  expect(nativeBytecodeFlags("bun-linux-arm64", "linux", "arm64")).toEqual([]);
  expect(nativeBytecodeFlags("bun-darwin-arm64", "linux", "arm64")).toEqual([]);
  expect(nativeBytecodeFlags("bun-windows-x64", "win32", "x64")).toEqual([]);
});
