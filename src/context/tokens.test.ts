import assert from "node:assert/strict";
import test from "node:test";
import { estimateTokens } from "./tokens.js";

test("estimateTokens rounds character counts up in groups of four", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("four"), 1);
  assert.equal(estimateTokens("five!"), 2);
});
