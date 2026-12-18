import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { EmbeddingFunction } from "../memory/embeddings.js";
import { SqliteMemoryStore } from "./sqlite-memory-store.js";

function unitVector(score = 1, residualAxis = 1): Float32Array {
  const vector = new Float32Array(384);
  vector[0] = score;
  vector[residualAxis] = Math.sqrt(1 - score * score);
  return vector;
}

function mappedEmbeddings(entries: Record<string, Float32Array>): EmbeddingFunction {
  return async (text) => {
    const vector = entries[text];
    if (!vector) {
      throw new Error(`Unexpected embedding input: ${text}`);
    }
    return new Float32Array(vector);
  };
}

test("SQLite memory store recalls a semantically related fact with no shared words", async () => {
  const fact = "The primary workload is hosted in Montreal.";
  const query = "Which city runs production?";
  const store = new SqliteMemoryStore(
    ":memory:",
    mappedEmbeddings({
      [fact]: unitVector(0.8),
      [query]: unitVector(),
    }),
  );
  try {
    assert.equal(await store.remember("user-a", fact), true);

    const matches = await store.recall("user-a", query);

    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.fact, fact);
    assert.ok((matches[0]?.score ?? 0) >= 0.3);
    assert.deepEqual(await store.recall("user-b", query), []);
  } finally {
    store.close();
  }
});

test("SQLite memory store forget only removes a fact owned by the requesting user", async () => {
  const firstFact = "The primary workload is hosted in Montreal.";
  const secondFact = "A separate team deploys from Lisbon.";
  const store = new SqliteMemoryStore(
    ":memory:",
    mappedEmbeddings({
      [firstFact]: unitVector(0.8),
      [secondFact]: unitVector(0.7),
      query: unitVector(),
    }),
  );
  try {
    await store.remember("user-a", firstFact);
    await store.remember("user-b", secondFact);
    const firstId = (await store.recall("user-a", "query"))[0]?.id;
    const secondId = (await store.recall("user-b", "query"))[0]?.id;

    assert.ok(firstId);
    assert.ok(secondId);
    assert.equal(await store.forget("user-a", secondId), false);
    assert.equal((await store.recall("user-b", "query"))[0]?.id, secondId);
    assert.equal(await store.forget("user-a", firstId), true);
    assert.deepEqual(await store.recall("user-a", "query"), []);
  } finally {
    store.close();
  }
});

test("SQLite memory store filters by threshold before applying the top-three limit", async () => {
  const query = "query";
  const scores = [0.29, 0.3, 0.6, 0.7, 0.8];
  const entries: Record<string, Float32Array> = { [query]: unitVector() };
  for (const [index, score] of scores.entries()) {
    entries[`fact-${index}`] = unitVector(score, index + 1);
  }
  const store = new SqliteMemoryStore(
    ":memory:",
    mappedEmbeddings(entries),
  );
  try {
    for (let index = 0; index < scores.length; index += 1) {
      await store.remember("user-a", `fact-${index}`);
    }

    const matches = await store.recall("user-a", query, 10);

    assert.equal(matches.length, 3);
    assert.deepEqual(
      matches.map(({ fact }) => fact),
      ["fact-4", "fact-3", "fact-2"],
    );
    assert.ok(matches.every(({ score }) => score >= 0.3));
  } finally {
    store.close();
  }
});

test("SQLite memory store persists fact fields and embedding BLOB across reopen", async (context) => {
  const databasePath = join(tmpdir(), `opspilot-memory-${randomUUID()}.db`);
  const fact = "A persistent fact";
  const query = "A related query";
  const embeddings = mappedEmbeddings({
    [fact]: unitVector(0.8),
    [query]: unitVector(),
  });
  context.after(() => rmSync(databasePath, { force: true }));

  const first = new SqliteMemoryStore(databasePath, embeddings);
  await first.remember("user-a", fact);
  const row = first._db
    .prepare("SELECT id, user_id, fact, embedding, created_at FROM memories")
    .get() as Record<string, unknown> | undefined;
  first.close();

  const reopened = new SqliteMemoryStore(databasePath, embeddings);
  try {
    assert.ok(row);
    assert.equal(Number(row.id), 1);
    assert.equal(String(row.user_id), "user-a");
    assert.equal(String(row.fact), fact);
    assert.ok(row.embedding instanceof Uint8Array);
    assert.equal((row.embedding as Uint8Array).byteLength, 384 * 4);
    assert.match(String(row.created_at), /^\d{4}-\d{2}-\d{2}T/);
    assert.equal((await reopened.recall("user-a", query))[0]?.fact, fact);
  } finally {
    reopened.close();
  }
});

test("SQLite memory store deduplicates only above 0.92 and keeps users isolated", async () => {
  const store = new SqliteMemoryStore(
    ":memory:",
    mappedEmbeddings({
      original: unitVector(),
      boundary: unitVector(0.92),
      duplicate: unitVector(0.921),
      query: unitVector(),
    }),
  );
  try {
    assert.equal(await store.remember("user-a", "original"), true);
    assert.equal(await store.remember("user-a", "boundary"), true);
    assert.equal(await store.remember("user-a", "duplicate"), false);
    assert.equal(await store.remember("user-b", "duplicate"), true);

    const userACount = store._db
      .prepare("SELECT COUNT(*) AS count FROM memories WHERE user_id = ?")
      .get("user-a") as { count: number };
    const userBCount = store._db
      .prepare("SELECT COUNT(*) AS count FROM memories WHERE user_id = ?")
      .get("user-b") as { count: number };
    assert.equal(Number(userACount.count), 2);
    assert.equal(Number(userBCount.count), 1);
  } finally {
    store.close();
  }
});

test("SQLite memory store atomically rejects concurrent duplicate facts", async () => {
  const fact = "A repeated fact";
  const store = new SqliteMemoryStore(
    ":memory:",
    mappedEmbeddings({ [fact]: unitVector() }),
  );
  try {
    const results = await Promise.all([
      store.remember("user-a", fact),
      store.remember("user-a", fact),
    ]);

    assert.deepEqual(results.sort(), [false, true]);
    const row = store._db.prepare("SELECT COUNT(*) AS count FROM memories").get() as {
      count: number;
    };
    assert.equal(Number(row.count), 1);
  } finally {
    store.close();
  }
});
