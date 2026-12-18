import assert from "node:assert/strict";
import test from "node:test";
import { SqliteConversationStore } from "./sqlite-conversation-store.js";

test("SQLite conversation store creates conversations and appends messages in order", async () => {
  const store = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await store.create();

    assert.ok(conversationId.length > 0);
    assert.deepEqual(await store.lastMessages(conversationId, 12), []);
    assert.equal(await store.lastMessages("unknown", 12), null);

    await store.append(conversationId, "user", "First question");
    await store.append(conversationId, "assistant", "First answer");

    const messages = await store.lastMessages(conversationId, 12);
    assert.deepEqual(
      messages?.map(({ role, content }) => ({ role, content })),
      [
        { role: "user", content: "First question" },
        { role: "assistant", content: "First answer" },
      ],
    );
    assert.deepEqual(
      messages?.map(({ id }) => id),
      [1, 2],
    );
  } finally {
    store.close();
  }
});

test("SQLite conversation store returns the newest messages in chronological order", async () => {
  const store = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await store.create();
    for (let index = 1; index <= 15; index += 1) {
      await store.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `message-${index}`,
      );
    }

    const messages = await store.lastMessages(conversationId, 3);
    assert.deepEqual(
      messages?.map(({ content }) => content),
      ["message-13", "message-14", "message-15"],
    );
  } finally {
    store.close();
  }
});

test("SQLite conversation schema rejects invalid message roles, blank content, and unknown conversations", async () => {
  const store = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await store.create();
    const insert = store._db.prepare(
      "INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)",
    );

    assert.throws(() => insert.run(conversationId, "system", "Invalid role"));
    assert.throws(() => insert.run(conversationId, "user", "   "));
    assert.throws(() => insert.run("unknown", "user", "Unknown conversation"));
  } finally {
    store.close();
  }
});

test("SQLite conversation stores are isolated in memory", async () => {
  const first = new SqliteConversationStore(":memory:");
  const second = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await first.create();
    await first.append(conversationId, "user", "Private to first store");

    assert.equal(await second.lastMessages(conversationId, 12), null);
  } finally {
    first.close();
    second.close();
  }
});

test("SQLite conversation store exposes only complete batches outside the recent window", async () => {
  const store = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await store.create();
    for (let index = 1; index <= 16; index += 1) {
      await store.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `message-${index}`,
      );
    }

    assert.equal(await store.getSummary(conversationId), null);
    const firstBatch = await store.summaryBatch(conversationId, 0, 8, 8);
    assert.deepEqual(firstBatch.map(({ id }) => id), [1, 2, 3, 4, 5, 6, 7, 8]);

    assert.equal(
      await store.saveSummary({
        conversationId,
        expectedSummarizedThroughMessageId: 0,
        summary: "First summary.",
        summarizedThroughMessageId: 8,
      }),
      true,
    );
    assert.deepEqual(await store.getSummary(conversationId), {
      conversationId,
      summary: "First summary.",
      summarizedThroughMessageId: 8,
    });
    assert.deepEqual(await store.summaryBatch(conversationId, 8, 8, 8), []);

    for (let index = 17; index <= 24; index += 1) {
      await store.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `message-${index}`,
      );
    }
    const nextBatch = await store.summaryBatch(conversationId, 8, 8, 8);
    assert.deepEqual(nextBatch.map(({ id }) => id), [9, 10, 11, 12, 13, 14, 15, 16]);
  } finally {
    store.close();
  }
});

test("SQLite conversation summary updates reject stale checkpoints without overwriting committed state", async () => {
  const store = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await store.create();
    assert.equal(
      await store.saveSummary({
        conversationId,
        expectedSummarizedThroughMessageId: 0,
        summary: "Committed summary.",
        summarizedThroughMessageId: 8,
      }),
      true,
    );
    assert.equal(
      await store.saveSummary({
        conversationId,
        expectedSummarizedThroughMessageId: 0,
        summary: "Stale summary.",
        summarizedThroughMessageId: 16,
      }),
      false,
    );
    assert.deepEqual(await store.getSummary(conversationId), {
      conversationId,
      summary: "Committed summary.",
      summarizedThroughMessageId: 8,
    });
  } finally {
    store.close();
  }
});

test("SQLite conversation summary schema enforces ownership, nonempty text, nonnegative checkpoints, and one row per conversation", async () => {
  const store = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await store.create();
    const insert = store._db.prepare(`
      INSERT INTO conversation_summaries
        (conversation_id, summary, summarized_through_message_id)
      VALUES (?, ?, ?)
    `);

    assert.throws(() => insert.run("unknown", "Summary", 8));
    assert.throws(() => insert.run(conversationId, "   ", 8));
    assert.throws(() => insert.run(conversationId, "Summary", -1));
    insert.run(conversationId, "Summary", 8);
    assert.throws(() => insert.run(conversationId, "Duplicate", 16));
  } finally {
    store.close();
  }
});
