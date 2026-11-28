import test from "node:test";
import assert from "node:assert/strict";
import {
  TERMINAL_FONT_FACES,
  TRANSIENT_ATTACH_RETRY_DELAYS_MS,
  isTransientAttachError,
  sanitizePasteLogLine,
  newCorrId,
} from "../src/components/terminalCanvasHelpers.ts";

test("isTransientAttachError matches EAGAIN / os error 11 only", () => {
  assert.equal(isTransientAttachError(new Error("Resource temporarily unavailable (os error 11)")), true);
  assert.equal(isTransientAttachError("EAGAIN on socket"), true);
  assert.equal(isTransientAttachError("Permission denied"), false);
});

test("sanitizePasteLogLine strips control chars, non-ASCII, and prepends corrId", () => {
  assert.equal(sanitizePasteLogLine("hello\nworld\tשלום", "abc123"), "corr=abc123 hello world ????");
  assert.equal(sanitizePasteLogLine("a".repeat(1200)).length, 900);
});

test("font faces, retry delays, and corrId generator have valid shapes", () => {
  assert.equal(TERMINAL_FONT_FACES.length, 4);
  assert.deepEqual(TRANSIENT_ATTACH_RETRY_DELAYS_MS, [150, 400, 900]);
  const id = newCorrId();
  assert.ok(id.length >= 6 && id.length <= 8);
});
