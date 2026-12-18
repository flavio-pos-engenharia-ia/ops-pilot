import assert from "node:assert/strict";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import test from "node:test";
import type { MemoryMatch, MemoryStore } from "./memory-store.js";
import { createLearningReflector } from "./learning-reflector.js";

function createMemoryStore() {
  const remembered: Array<{ userId: string; fact: string }> = [];
  const store: MemoryStore = {
    async remember(userId, fact) {
      remembered.push({ userId, fact });
      return true;
    },
    async recall(): Promise<MemoryMatch[]> {
      return [];
    },
    async forget() {
      return false;
    },
  };

  return { store, remembered };
}

function structuredModel(response: unknown) {
  return new FakeListChatModel({ responses: [JSON.stringify(response)] });
}

test("learning reflector remembers one explicit durable fact for its user", async () => {
  const { store, remembered } = createMemoryStore();
  const reflector = createLearningReflector({
    modelFactory: () =>
      structuredModel({
        hasLearning: true,
        fact: "Prefere resumos de incidentes concisos.",
      }),
    memory: store,
  });

  await reflector.reflect("user-a", "Prefiro resumos de incidentes concisos.");

  assert.deepEqual(remembered, [
    { userId: "user-a", fact: "Prefere resumos de incidentes concisos." },
  ]);
});

test("learning reflector does not remember rejected or unsafe decisions", async () => {
  const { store, remembered } = createMemoryStore();
  let modelCalls = 0;
  const reflector = createLearningReflector({
    modelFactory: () => {
      modelCalls += 1;
      return structuredModel({ hasLearning: false, fact: "" });
    },
    memory: store,
  });

  await reflector.reflect("user-a", "Reinicie o serviço agora.");
  await reflector.reflect("user-a", "Minha senha é hunter2.");
  await reflector.reflect("user-a", "I have diabetes.");
  await reflector.reflect(
    "user-a",
    "Forget that I prefer concise incident summaries.",
  );

  assert.equal(modelCalls, 1);
  assert.deepEqual(remembered, []);
});

test("learning reflector does not persist sensitive facts returned by the model", async () => {
  const { store, remembered } = createMemoryStore();
  const reflector = createLearningReflector({
    modelFactory: () =>
      structuredModel({
        hasLearning: true,
        fact: "The user has diabetes.",
      }),
    memory: store,
  });

  await reflector.reflect("user-a", "I prefer concise incident summaries.");

  assert.deepEqual(remembered, []);
});

test("learning reflector rejects malformed structured output", async () => {
  const { store, remembered } = createMemoryStore();
  const reflector = createLearningReflector({
    modelFactory: () =>
      new FakeListChatModel({ responses: ["not structured output"] }),
    memory: store,
  });

  await assert.rejects(
    reflector.reflect("user-a", "Prefiro respostas concisas."),
  );
  assert.deepEqual(remembered, []);
});
