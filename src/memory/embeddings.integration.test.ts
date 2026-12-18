import assert from "node:assert/strict";
import test from "node:test";
import { embedText } from "./embeddings.js";

const enabled = process.env.OPSPILOT_MODEL_SMOKE === "1";

test(
  "all-MiniLM embeddings recall a paraphrase without shared words",
  { skip: !enabled },
  async () => {
    const fact = await embedText(
      "The primary workload is hosted in Montreal.",
    );
    const query = await embedText("Which city runs production?");
    let score = 0;
    for (let index = 0; index < fact.length; index += 1) {
      score += (fact[index] ?? 0) * (query[index] ?? 0);
    }

    assert.equal(fact.length, 384);
    assert.equal(query.length, 384);
    assert.ok(score >= 0.3, `Expected semantic score >= 0.3, got ${score}`);
  },
);
