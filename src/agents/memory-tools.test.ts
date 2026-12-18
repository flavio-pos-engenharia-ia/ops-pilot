import assert from "node:assert/strict";
import test from "node:test";
import type { MemoryStore } from "../memory/memory-store.js";
import { createForgetPreferenceTool } from "./memory-tools.js";

function createMemoryStore(
  forget: MemoryStore["forget"],
): MemoryStore {
  return {
    async remember() {
      return true;
    },
    async recall() {
      return [];
    },
    forget,
  };
}

test("forget_preference removes only the visible memory for its bound user", async () => {
  const calls: Array<{ userId: string; memoryId: number }> = [];
  const tool = createForgetPreferenceTool({
    userId: "user-a",
    memoryIds: [42],
    memory: createMemoryStore(async (userId, memoryId) => {
      calls.push({ userId, memoryId });
      return true;
    }),
  });

  assert.equal(tool.name, "forget_preference");
  assert.equal(await tool.invoke({ memoryId: 42 }), '{"forgotten":true}');
  assert.deepEqual(calls, [{ userId: "user-a", memoryId: 42 }]);
});

test("forget_preference returns false without accessing memories outside its context", async () => {
  let forgetCalls = 0;
  const tool = createForgetPreferenceTool({
    userId: "user-a",
    memoryIds: [42],
    memory: createMemoryStore(async () => {
      forgetCalls += 1;
      return true;
    }),
  });

  assert.equal(await tool.invoke({ memoryId: 99 }), '{"forgotten":false}');
  assert.equal(forgetCalls, 0);
});

test("forget_preference validates a positive ID and rejects model-supplied user IDs", async () => {
  const tool = createForgetPreferenceTool({
    userId: "user-a",
    memoryIds: [42],
    memory: createMemoryStore(async () => true),
  });

  assert.throws(() => tool.schema.parse({ memoryId: 0 }));
  assert.throws(() =>
    tool.schema.parse({ memoryId: 42, userId: "user-b" }),
  );
});

test("forget_preference propagates persistence errors", async () => {
  const tool = createForgetPreferenceTool({
    userId: "user-a",
    memoryIds: [42],
    memory: createMemoryStore(async () => {
      throw new Error("database unavailable");
    }),
  });

  await assert.rejects(tool.invoke({ memoryId: 42 }), /database unavailable/);
});
