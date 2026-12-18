import assert from "node:assert/strict";
import test from "node:test";
import { estimateTokens } from "./tokens.js";
import {
  buildContext,
  parseContextBudgets,
  type BuildInput,
} from "./context-builder.js";

function makeInput(overrides: Partial<BuildInput> = {}): BuildInput {
  return {
    systemPrompt: "SYSTEM PROMPT",
    summary: null,
    history: [],
    memories: [],
    message: "Current user message",
    budgets: { summary: 200, history: 1200, memories: 300 },
    ...overrides,
  };
}

test("parseContextBudgets applies defaults and accepts independent overrides", () => {
  assert.deepEqual(parseContextBudgets({}), {
    summary: 200,
    history: 1200,
    memories: 300,
  });
  assert.deepEqual(
    parseContextBudgets({
      CONTEXT_BUDGET_SUMMARY: "0",
      CONTEXT_BUDGET_WINDOW: "24",
      CONTEXT_BUDGET_MEMORIES: "7",
    }),
    { summary: 0, history: 24, memories: 7 },
  );
});

test("parseContextBudgets rejects empty, negative, fractional, nonnumeric, and unsafe values", () => {
  for (const value of ["", "-1", "1.5", "invalid", "9007199254740992"]) {
    assert.throws(
      () => parseContextBudgets({ CONTEXT_BUDGET_WINDOW: value }),
      /CONTEXT_BUDGET_WINDOW/,
    );
  }
});

test("buildContext never cuts summary, system prompt, or current message and preserves section order", () => {
  const summary = "important summary ".repeat(80);
  const result = buildContext(
    makeInput({
      summary,
      budgets: { summary: 0, history: 0, memories: 0 },
    }),
  );
  const prompt = result.question;

  assert.ok(prompt.startsWith("SYSTEM PROMPT"));
  assert.ok(prompt.includes(`Resumo da conversa:\n${summary}`));
  assert.ok(prompt.endsWith("Solicitação do usuário: Current user message"));
  assert.ok(
    prompt.indexOf("SYSTEM PROMPT") <
      prompt.indexOf("Resumo da conversa:"),
  );
  assert.equal(prompt.includes("Histórico recente da conversa:"), false);
  assert.equal(prompt.includes("Memórias relevantes do usuário:"), false);
});

test("buildContext drops oldest history and lowest-score memories without mutating input", () => {
  const history = [
    { id: 1, conversationId: "c1", role: "user" as const, content: "oldest" },
    { id: 2, conversationId: "c1", role: "assistant" as const, content: "middle" },
    { id: 3, conversationId: "c1", role: "assistant" as const, content: "newest" },
  ];
  const memories = [
    {
      id: 1,
      fact: "low score",
      createdAt: "2026-01-01T00:00:00.000Z",
      score: 0.1,
    },
    {
      id: 2,
      fact: "tied first",
      createdAt: "2026-01-02T00:00:00.000Z",
      score: 0.5,
    },
    {
      id: 3,
      fact: "tied second",
      createdAt: "2026-01-03T00:00:00.000Z",
      score: 0.5,
    },
    {
      id: 4,
      fact: "high score",
      createdAt: "2026-01-04T00:00:00.000Z",
      score: 0.9,
    },
  ];
  const originalHistory = structuredClone(history);
  const originalMemories = structuredClone(memories);
  const historyBudget = estimateTokens(
    "Histórico recente da conversa:\nassistant: newest",
  );
  const memoriesBudget = estimateTokens(
    "Memórias relevantes do usuário:\n- [3] tied second\n- [4] high score",
  );

  const result = buildContext(
    makeInput({
      history,
      memories,
      budgets: {
        summary: 200,
        history: historyBudget,
        memories: memoriesBudget,
      },
    }),
  );

  assert.ok(result.question.includes("assistant: newest"));
  assert.equal(result.question.includes("oldest"), false);
  assert.equal(result.question.includes("middle"), false);
  assert.ok(result.question.includes("- [3] tied second"));
  assert.ok(result.question.includes("- [4] high score"));
  assert.equal(result.question.includes("low score"), false);
  assert.equal(result.question.includes("tied first"), false);
  assert.deepEqual(history, originalHistory);
  assert.deepEqual(memories, originalMemories);
  assert.ok(result.contextBreakdown.history <= historyBudget);
  assert.ok(result.contextBreakdown.memories <= memoriesBudget);
});
