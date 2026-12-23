import { expect, it } from "vitest";
import { decryptString } from "./index";

// Sample from the SDK's own unit tests: KEY, ENCRYPTED and DECRYPTED in
// crates/bitwarden-wasm-internal/src/pure_crypto.rs of https://github.com/bitwarden/sdk-internal at
// e5d44db24d3a9f49ada86a60b374036a38903b76, the commit the pinned npm version is built from.
const KEY = Uint8Array.of(
  ...[81, 142, 1, 228, 222, 3, 3, 133, 34, 176, 35, 66, 150, 6, 109, 70],
  ...[190, 149, 47, 47, 89, 23, 144, 87, 92, 46, 220, 13, 148, 106, 162, 234],
  ...[202, 139, 136, 33, 16, 200, 8, 73, 176, 172, 185, 187, 224, 10, 65, 223],
  ...[228, 54, 92, 181, 8, 213, 162, 221, 117, 254, 245, 111, 55, 211, 77, 29],
);
const ENCRYPTED =
  "2.Dh7AFLXR+LXcxUaO5cRjpg==|uXyhubjAoNH8lTdy/zgJDQ==|cHEMboj0MYsU5yDRQ1rLCgxcjNbKRc1PWKuv8bpU5pM=";

it("decrypts the sample from the SDK's own unit tests", async () => {
  await expect(decryptString(ENCRYPTED, KEY)).resolves.toBe("test");
});
