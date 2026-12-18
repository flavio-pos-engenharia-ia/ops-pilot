import assert from "node:assert/strict";
import { tool, type StructuredToolInterface } from "@langchain/core/tools";
import test from "node:test";
import { z } from "zod";
import { AIMessage, AIMessageChunk } from "@langchain/core/messages";
import { BaseChatModel, type BindToolsInput } from "@langchain/core/language_models/chat_models";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda } from "@langchain/core/runnables";
import { createModel } from "../agents/model.js";
import { createReactStrategy } from "../agents/react.js";
import { createConversationSummarizer } from "./conversation-summarizer.js";
import { createLearningReflector } from "../memory/learning-reflector.js";
import type {
  ReasoningStrategy,
  StrategyInput,
  StrategyResult,
} from "../agents/types.js";
import type { MemoryMatch, MemoryStore } from "../memory/memory-store.js";
import {
  ChatTimeoutError,
  ConversationNotFoundError,
  MemoryUnavailableError,
  ModelUnavailableError,
  RequestTracePersistenceError,
  UnknownStrategyError,
} from "./domain-errors.js";
import {
  MemoryRequestTraceStore,
  type RequestTraceStore,
} from "../store/request-trace-store.js";
import { createTraceLogger, type TraceLogger } from "../obs/logger.js";
import {
  ChatService,
  type ChatServiceDependencies,
} from "./chat-service.js";
import { estimateTokens } from "../context/tokens.js";
import type { ConversationMessage } from "../store/conversation-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";

function memoryStore(
  recall: (
    userId: string,
    query: string,
  ) => Promise<MemoryMatch[]> = async () => [],
): MemoryStore {
  return {
    async remember() {
      return true;
    },
    recall,
    async forget() {
      return false;
    },
  };
}

type LearningReflectorStub = {
  reflect(userId: string, message: string): Promise<void>;
};

const idleLearningReflector: LearningReflectorStub = {
  async reflect() {},
};

interface SummarizerInput {
  previousSummary: string | null;
  messages: readonly ConversationMessage[];
}

interface SummarizerOutput {
  summary: string;
  promptTokens: number | null;
}

interface SummarizerStub {
  summarize(input: SummarizerInput): Promise<SummarizerOutput>;
}

type ChatServiceTestDependencies = Omit<
  ChatServiceDependencies,
  "learningReflector" | "summarizer"
> & {
  learningReflector?: LearningReflectorStub;
  summarizer?: SummarizerStub;
};

function createChatService(
  dependencies: ChatServiceTestDependencies,
): ChatService {
  return new ChatService({
    router: async () => ({ parsed: { route: "react", reason: "Consulta direta." }, promptTokens: 0 }),
    ...dependencies,
    learningReflector:
      dependencies.learningReflector ?? idleLearningReflector,
    summarizer:
      dependencies.summarizer ??
      {
        async summarize() {
          throw new Error("Unexpected conversation summarization");
        },
      },
  });
}

function fakeStrategy(
  name: ReasoningStrategy["name"],
  inputs: StrategyInput[],
): ReasoningStrategy {
  return {
    name,
    async run(input) {
      inputs.push(input);
      return {
        answer: `${name} answer`,
        trace: [{ node: "react", type: "answer", sequence: 1, content: `${name} answer` }],
        metrics: { llmCalls: 1, latencyMs: 2, promptTokens: null },
      };
    },
  };
}

function registry(...strategies: ReasoningStrategy[]) {
  return new Map(strategies.map((strategy) => [strategy.name, strategy]));
}

function assertConciseResponseGuidance(
  input: StrategyInput | undefined,
  userMessage: string,
): void {
  assert.ok(input);
  assert.equal(input.maxIterations, 8);
  assert.match(input.question, /responda de forma concisa/i);
  assert.match(input.question, /consulta externa falhar.*limitação/i);
  assert.ok(input.question.includes(`Solicitação do usuário: ${userMessage}`));
}

test("chat service follows automatic routing to react and maps the message with the arena iteration limit", async (context) => {
  const inputs: StrategyInput[] = [];
  const react = fakeStrategy("react", inputs);
  const plan = fakeStrategy("plan-and-execute", []);
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const service = createChatService({
    strategies: registry(react, plan),
    conversations,
    memory: memoryStore(),
  });

  const result = await service.execute({
    userId: "user-a",
    message: "Check active alerts",
  });

  assert.equal(result.answer, "react answer");
  assert.ok(result.conversationId);
  assert.equal(result.metrics.historyMessages, 0);
  assertConciseResponseGuidance(inputs[0], "Check active alerts");
  assert.deepEqual(
    (await conversations.lastMessages(result.conversationId, 12))?.map(
      ({ role, content }) => ({ role, content }),
    ),
    [
      { role: "user", content: "Check active alerts" },
      { role: "assistant", content: "react answer" },
    ],
  );
});

test("chat service selects the requested strategy and applies reflection only when requested", async (context) => {
  const inputs: StrategyInput[] = [];
  const react = fakeStrategy("react", []);
  const plan = fakeStrategy("plan-and-execute", inputs);
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  let decoratedStrategy: ReasoningStrategy | undefined;
  const service = createChatService({
    strategies: registry(react, plan),
    router: async () => assert.fail("unexpected router"),
    conversations,
    memory: memoryStore(),
    reflectionFactory(strategy) {
      decoratedStrategy = strategy;
      return {
        name: `reflect:${strategy.name}`,
        async run(input): Promise<StrategyResult> {
          return strategy.run(input);
        },
      };
    },
  });

  const result = await service.execute({
    userId: "user-a",
    message: "Investigate the incidents",
    strategy: "plan-and-execute",
    reflect: true,
  });

  assert.equal(decoratedStrategy, plan);
  assert.ok(result.trace.some(e => e.type === "route" && e.source === "override" && e.route === "plan-and-execute"));
  assert.equal(result.answer, "plan-and-execute answer");
  assertConciseResponseGuidance(inputs[0], "Investigate the incidents");
});

test("chat service rejects when a strategy exceeds its deadline", async (context) => {
  const slowStrategy: ReasoningStrategy = {
    name: "react",
    async run() {
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
      return {
        answer: "late answer",
        trace: [{ node: "react", type: "answer", sequence: 1, content: "late answer" }],
        metrics: { llmCalls: 1, latencyMs: 40, promptTokens: null },
      };
    },
  };
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const service = createChatService({
    strategies: new Map([[slowStrategy.name, slowStrategy]]),
    conversations,
    memory: memoryStore(),
    timeoutMs: 5,
  });

  await assert.rejects(
    service.execute({ userId: "user-a", message: "Check active alerts" }),
    ChatTimeoutError,
  );
});

test("chat service clears the deadline timer when a strategy finishes in time", async (context) => {
  const originalClearTimeout = globalThis.clearTimeout;
  let clearTimeoutCalled = false;
  globalThis.clearTimeout = (timeout) => {
    clearTimeoutCalled = true;
    originalClearTimeout(timeout);
  };

  try {
    const inputs: StrategyInput[] = [];
    const conversations = new SqliteConversationStore(":memory:");
    context.after(() => conversations.close());
    const service = createChatService({
      strategies: new Map([["react", fakeStrategy("react", inputs)]]),
      conversations,
      memory: memoryStore(),
      timeoutMs: 100,
    });

    await service.execute({ userId: "user-a", message: "Check active alerts" });
    assert.equal(clearTimeoutCalled, true);
  } finally {
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("chat service creates and resumes conversations with role-labelled history", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    await conversations.append(conversationId, "user", "Earlier question");
    await conversations.append(conversationId, "assistant", "Earlier answer");
    const inputs: StrategyInput[] = [];
    const plan = fakeStrategy("plan-and-execute", inputs);
    const service = createChatService({
      strategies: registry(fakeStrategy("react", []), plan),
      router: async () => ({
        parsed: { route: "plan-and-execute", reason: "Etapas dependentes." },
        promptTokens: 3,
      }),
      conversations,
      memory: memoryStore(),
    });

    const result = await service.execute({
      userId: "user-a",
      message: "Continue the investigation",
      conversationId,
    });

    assert.equal(result.answer, "plan-and-execute answer");
    assert.equal(result.conversationId, conversationId);
    assert.equal(result.metrics.historyMessages, 2);
    assert.equal(result.trace[1]?.type, "route");
    assert.equal(result.metrics.llmCalls, 2);
    assert.match(inputs[0]?.question ?? "", /user: Earlier question/);
    assert.match(inputs[0]?.question ?? "", /assistant: Earlier answer/);
    assert.match(inputs[0]?.question ?? "", /Solicitação do usuário: Continue the investigation/);
    assert.deepEqual(
      (await conversations.lastMessages(conversationId, 12))?.map(
        ({ role, content }) => ({ role, content }),
      ),
      [
        { role: "user", content: "Earlier question" },
        { role: "assistant", content: "Earlier answer" },
        { role: "user", content: "Continue the investigation" },
        { role: "assistant", content: "plan-and-execute answer" },
      ],
    );
  } finally {
    conversations.close();
  }
});

test("chat service rejects unknown conversations before invoking a strategy", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  const inputs: StrategyInput[] = [];
  const service = createChatService({
    strategies: registry(fakeStrategy("react", inputs)),
    conversations,
    memory: memoryStore(),
  });

  try {
    await assert.rejects(
      service.execute({
        userId: "user-a",
        message: "Do not run",
        conversationId: "unknown",
      }),
      { code: "CONVERSATION_NOT_FOUND" },
    );
    assert.deepEqual(inputs, []);
  } finally {
    conversations.close();
  }
});

test("chat service keeps the user message when strategy generation fails", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  const conversationId = await conversations.create();
  const failingStrategy: ReasoningStrategy = {
    name: "react",
    async run() {
      throw new Error("model unavailable");
    },
  };
  const service = createChatService({
    strategies: registry(failingStrategy),
    conversations,
    memory: memoryStore(),
  });

  try {
    await assert.rejects(
      service.execute({
        userId: "user-a",
        message: "Keep this request",
        conversationId,
      }),
      /model unavailable/,
    );
    assert.deepEqual(
      (await conversations.lastMessages(conversationId, 12))?.map(
        ({ role, content }) => ({ role, content }),
      ),
      [{ role: "user", content: "Keep this request" }],
    );
  } finally {
    conversations.close();
  }
});

test("chat service includes only the eight latest messages and keeps older messages stored", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    for (let index = 1; index <= 14; index += 1) {
      await conversations.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `history-${index}`,
      );
    }

    const inputs: StrategyInput[] = [];
    const service = createChatService({
      strategies: registry(fakeStrategy("react", inputs)),
      conversations,
      memory: memoryStore(),
    });
    const result = await service.execute({
      userId: "user-a",
      message: "Current request",
      conversationId,
    });

    assert.equal(result.metrics.historyMessages, 8);
    assert.doesNotMatch(inputs[0]?.question ?? "", /history-[1-6](?:\n|$)/);
    assert.ok(
      (inputs[0]?.question.indexOf("user: history-7") ?? -1) <
        (inputs[0]?.question.indexOf("assistant: history-8") ?? -1),
    );
    assert.match(inputs[0]?.question ?? "", /assistant: history-14/);
    const stored = await conversations.lastMessages(conversationId, 20);
    assert.equal(stored?.length, 16);
    assert.equal(stored?.[0]?.content, "history-1");
  } finally {
    conversations.close();
  }
});

test("chat service waits for eight displaced messages before summarizing", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    for (let index = 1; index <= 15; index += 1) {
      await conversations.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `history-${index}`,
      );
    }

    const inputs: StrategyInput[] = [];
    const summaryCalls: SummarizerInput[] = [];
    const service = createChatService({
      strategies: registry(fakeStrategy("react", inputs)),
      conversations,
      memory: memoryStore(),
      summarizer: {
        async summarize(input) {
          summaryCalls.push(input);
          return { summary: "Unexpected summary", promptTokens: 7 };
        },
      },
    });

    const result = await service.execute({
      userId: "user-a",
      message: "Current request",
      conversationId,
    });

    assert.equal(summaryCalls.length, 0);
    assert.equal(result.metrics.historyMessages, 8);
    assert.doesNotMatch(inputs[0]?.question ?? "", /history-6(?:\n|$)/);
    assert.match(inputs[0]?.question ?? "", /assistant: history-14/);
    assert.deepEqual(result.trace.map(({ type }) => type), ["context", "route", "answer"]);
  } finally {
    conversations.close();
  }
});

test("chat service merges every complete batch into context and summary-call metrics", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    for (let index = 1; index <= 24; index += 1) {
      await conversations.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `history-${index}`,
      );
    }

    const inputs: StrategyInput[] = [];
    const summaryCalls: SummarizerInput[] = [];
    const strategy: ReasoningStrategy = {
      name: "react",
      async run(input) {
        inputs.push(input);
        return {
          answer: "A supported answer.",
          trace: [{ node: "react", type: "answer", sequence: 1, content: "A supported answer." }],
          metrics: { llmCalls: 2, latencyMs: 2, promptTokens: 13 },
        };
      },
    };
    const service = createChatService({
      strategies: registry(strategy),
      conversations,
      memory: memoryStore(),
      summarizer: {
        async summarize(input) {
          summaryCalls.push(input);
          return {
            summary: `summary-${summaryCalls.length}`,
            promptTokens: summaryCalls.length === 1 ? 5 : 7,
          };
        },
      },
    });

    const result = await service.execute({
      userId: "user-a",
      message: "Current request",
      conversationId,
    });

    assert.deepEqual(
      summaryCalls.map(({ messages }) => messages.map(({ id }) => id)),
      [
        [1, 2, 3, 4, 5, 6, 7, 8],
        [9, 10, 11, 12, 13, 14, 15, 16],
      ],
    );
    assert.deepEqual(
      summaryCalls.map(({ previousSummary }) => previousSummary),
      [null, "summary-1"],
    );
    assert.match(inputs[0]?.question ?? "", /summary-2/);
    assert.match(inputs[0]?.question ?? "", /assistant: history-24/);
    assert.equal(result.metrics.historyMessages, 8);
    const expectedHistory = [
      "Resumo da conversa:\nsummary-2",
      `Histórico recente da conversa:\n${Array.from(
        { length: 8 },
        (_, index) => {
          const messageNumber = index + 17;
          const role = messageNumber % 2 === 0 ? "assistant" : "user";
          return `${role}: history-${messageNumber}`;
        },
      ).join("\n")}`,
    ].join("\n\n");
    assert.equal(result.metrics.contextBreakdown.history, estimateTokens(expectedHistory));
    assert.equal(result.metrics.llmCalls, 5);
    assert.equal(result.metrics.promptTokens, 25);
    assert.deepEqual(
      result.trace.map(({ type, sequence, ...event }) => ({
        type,
        sequence,
        ...event,
      })),
      [
        { node: "context", type: "summarize", sequence: 1, messageCount: 8 },
        { node: "context", type: "summarize", sequence: 2, messageCount: 8 },
        { node: "context", type: "context", sequence: 3, contextBreakdown: result.metrics.contextBreakdown },
        { node: "router", type: "route", sequence: 4, route: "react", reason: "Consulta direta.", source: "automatic" },
        { node: "response", type: "answer", sequence: 5, content: "A supported answer." },
      ],
    );
  } finally {
    conversations.close();
  }
});

test("chat service injects only the recalled facts for the requested user", async (context) => {
  const inputs: StrategyInput[] = [];
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const calls: Array<{ userId: string; query: string }> = [];
  const service = createChatService({
    strategies: registry(fakeStrategy("react", inputs)),
    conversations,
    memory: memoryStore(async (userId, query) => {
      calls.push({ userId, query });
      return [
        {
          id: 1,
          fact: "The production workload is hosted in Montreal.",
          createdAt: "2026-01-01T00:00:00.000Z",
          score: 0.8,
        },
      ];
    }),
  });

  await service.execute({
    userId: "user-a",
    message: "Which city runs production?",
  });

  assert.deepEqual(calls, [
    { userId: "user-a", query: "Which city runs production?" },
  ]);
  assert.match(
    inputs[0]?.question ?? "",
    /Memórias relevantes do usuário:\n- \[1\] The production workload is hosted in Montreal\./,
  );
  assert.doesNotMatch(inputs[0]?.question ?? "", /user-a/);
});

test("chat service continues without a memory section when recall is empty", async (context) => {
  const inputs: StrategyInput[] = [];
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const service = createChatService({
    strategies: registry(fakeStrategy("react", inputs)),
    conversations,
    memory: memoryStore(),
  });

  const result = await service.execute({
    userId: "user-a",
    message: "Check active alerts",
  });

  assert.doesNotMatch(inputs[0]?.question ?? "", /Memórias relevantes do usuário/);
  assert.deepEqual(result.metrics.contextBreakdown, {
    instructions: 33,
    memories: 0,
    history: 0,
    userMessage: 11,
  });
});

test("chat service estimates each formatted context source independently", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    await conversations.append(conversationId, "user", "Earlier alert");
    await conversations.append(conversationId, "assistant", "Opened incident");

    const service = createChatService({
      strategies: registry(fakeStrategy("react", [])),
      conversations,
      memory: memoryStore(async () => [
        {
          id: 1,
          fact: "The API runs in Montreal.",
          createdAt: "2026-01-01T00:00:00.000Z",
          score: 0.8,
        },
      ]),
    });
    const result = await service.execute({
      userId: "user-a",
      message: "Continue this incident",
      conversationId,
    });

    assert.deepEqual(result.metrics.contextBreakdown, {
      instructions: 33,
      memories: 16,
      history: 20,
      userMessage: 12,
    });
  } finally {
    conversations.close();
  }
});

test("chat service translates memory failures and does not invoke a strategy", async (context) => {
  const inputs: StrategyInput[] = [];
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const service = createChatService({
    strategies: registry(fakeStrategy("react", inputs)),
    conversations,
    memory: memoryStore(async () => {
      throw new Error("private database detail");
    }),
  });

  await assert.rejects(
    service.execute({ userId: "user-a", message: "Check active alerts" }),
    MemoryUnavailableError,
  );
  assert.deepEqual(inputs, []);
});

test("chat exposes visible memory IDs to forgetting and skips relearning after removal", async (context) => {
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const memory = memoryStore(async () => [
    {
      id: 42,
      fact: "Prefere resumos de incidentes concisos.",
      createdAt: "2025-01-01T00:00:00.000Z",
      score: 0.9,
    },
  ]);
  const forgetTool = tool(async () => '{"forgotten":true}', {
    name: "forget_preference",
    description: "Forgets one preference.",
    schema: z.object({ memoryId: z.number().int().positive() }),
  });
  const factoryCalls: Array<{ userId: string; memoryIds: readonly number[] }> = [];
  let receivedQuestion = "";
  let receivedTools: readonly StructuredToolInterface[] | undefined;
  const reflectionCalls: Array<{ userId: string; message: string }> = [];
  const strategy: ReasoningStrategy = {
    name: "react",
    async run(input, runContext) {
      receivedQuestion = input.question;
      receivedTools = runContext?.tools;
      return {
        answer: "Preference forgotten.",
        trace: [
          {
            node: "react", type: "action",
            sequence: 1,
            action: { tool: "forget_preference", args: { memoryId: 42 } },
          },
          {
            node: "react", type: "observation",
            sequence: 2,
            observation: { tool: "forget_preference", result: '{"forgotten":true}' },
          },
          { node: "react", type: "answer", sequence: 3, content: "Preference forgotten." },
        ],
        metrics: { llmCalls: 1, latencyMs: 1, promptTokens: null },
      };
    },
  };
  const service = createChatService({
    strategies: registry(strategy),
    conversations,
    memory,
    forgetPreferenceToolFactory(userId, memoryIds) {
      factoryCalls.push({ userId, memoryIds });
      return forgetTool;
    },
    learningReflector: {
      async reflect(userId, message) {
        reflectionCalls.push({ userId, message });
      },
    },
  });

  await service.execute({
    userId: "user-a",
    message: "Forget that I prefer concise incident summaries.",
  });
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.match(receivedQuestion, /\[42\] Prefere resumos de incidentes concisos\./);
  assert.deepEqual(factoryCalls, [{ userId: "user-a", memoryIds: [42] }]);
  assert.deepEqual(receivedTools, [forgetTool]);
  assert.deepEqual(reflectionCalls, []);
});

test("chat service starts learning from only the current user message without waiting", async (context) => {
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const conversationId = await conversations.create();
  await conversations.append(conversationId, "user", "Earlier user message");
  await conversations.append(conversationId, "assistant", "Earlier answer");
  let releaseLearning!: () => void;
  const pendingLearning = new Promise<void>((resolve) => {
    releaseLearning = resolve;
  });
  const reflected: Array<{ userId: string; message: string }> = [];
  const service = createChatService({
    strategies: registry(fakeStrategy("react", [])),
    conversations,
    memory: memoryStore(),
    learningReflector: {
      async reflect(userId, message) {
        reflected.push({ userId, message });
        return pendingLearning;
      },
    },
  });
  let timeout: NodeJS.Timeout | undefined;

  try {
    const result = await Promise.race([
      service.execute({
        userId: "user-a",
        message: "I prefer concise incident summaries.",
        conversationId,
      }),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Chat waited for background learning")),
          250,
        );
      }),
    ]);

    assert.equal(result.answer, "react answer");
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(reflected, [
      {
        userId: "user-a",
        message: "I prefer concise incident summaries.",
      },
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
    releaseLearning();
  }
});

test("chat service logs a sanitized learning failure without changing the response", async () => {
  const originalError = console.error;
  const logged: string[] = [];
  console.error = (...values: unknown[]) => {
    logged.push(values.map(String).join(" "));
  };
  const conversations = new SqliteConversationStore(":memory:");
  const service = createChatService({
    strategies: registry(fakeStrategy("react", [])),
    conversations,
    memory: memoryStore(),
    learningReflector: {
      async reflect() {
        throw new Error("sensitive learning input");
      },
    },
  });

  try {
    const result = await service.execute({
      userId: "user-a",
      message: "I prefer concise incident summaries.",
    });
    await new Promise<void>((resolve) => setImmediate(resolve));

    assert.equal(result.answer, "react answer");
    assert.equal(logged.length, 1);
    assert.match(logged[0] ?? "", /Learning reflection failed/);
    assert.doesNotMatch(logged[0] ?? "", /sensitive learning input|user-a|concise/);
  } finally {
    console.error = originalError;
    conversations.close();
  }
});

test("chat service keeps strategy token usage separate from background learning", async (context) => {
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  let releaseLearning!: () => void;
  const pendingLearning = new Promise<void>((resolve) => {
    releaseLearning = resolve;
  });
  const strategy: ReasoningStrategy = {
    name: "react",
    async run() {
      return {
        answer: "Answer.",
        trace: [{ node: "react", type: "answer", sequence: 1, content: "Answer." }],
        metrics: { llmCalls: 1, latencyMs: 1, promptTokens: 19 },
      };
    },
  };
  const service = createChatService({
    strategies: registry(strategy),
    conversations,
    memory: memoryStore(),
    learningReflector: {
      async reflect() {
        return pendingLearning;
      },
    },
  });

  try {
    const result = await service.execute({
      userId: "user-a",
      message: "Check alerts.",
    });

    assert.equal(result.metrics.promptTokens, 19);
  } finally {
    releaseLearning();
  }
});

test("chat service applies the same section budgets to base and reflected strategies", async (context) => {
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const reactInputs: StrategyInput[] = [];
  const planInputs: StrategyInput[] = [];
  const react = fakeStrategy("react", reactInputs);
  const plan = fakeStrategy("plan-and-execute", planInputs);
  const summary = "Preserve this summary.".repeat(80);
  const memories: MemoryMatch[] = [
    {
      id: 1,
      fact: "Low-ranked fact",
      createdAt: "2026-01-01T00:00:00.000Z",
      score: 0.1,
    },
    {
      id: 2,
      fact: "Highest-ranked fact",
      createdAt: "2026-01-02T00:00:00.000Z",
      score: 0.9,
    },
  ];

  async function seedConversation(): Promise<string> {
    const conversationId = await conversations.create();
    await conversations.append(conversationId, "user", "old history entry");
    await conversations.append(conversationId, "assistant", "middle history entry");
    await conversations.append(conversationId, "user", "latest history entry");
    const history = await conversations.lastMessages(conversationId, 8);
    const checkpoint = history?.at(-1)?.id;
    assert.ok(checkpoint);
    assert.equal(
      await conversations.saveSummary({
        conversationId,
        expectedSummarizedThroughMessageId: 0,
        summary,
        summarizedThroughMessageId: checkpoint,
      }),
      true,
    );
    return conversationId;
  }

  const reactConversation = await seedConversation();
  const reflectedConversation = await seedConversation();
  const service = createChatService({
    strategies: registry(react, plan),
    router: async () => assert.fail("unexpected router"),
    conversations,
    memory: memoryStore(async () => memories),
    contextBudgets: {
      summary: 0,
      history: estimateTokens(
        "Histórico recente da conversa:\nuser: latest history entry",
      ),
      memories: estimateTokens(
        "Memórias relevantes do usuário:\n- [2] Highest-ranked fact",
      ),
    },
    reflectionFactory(strategy) {
      return {
        name: `reflect:${strategy.name}`,
        run(input, strategyContext) {
          return strategy.run(input, strategyContext);
        },
      };
    },
  });

  const reactResult = await service.execute({
    userId: "user-a",
    message: "Current request",
    conversationId: reactConversation,
    strategy: "react",
  });
  const reflectedResult = await service.execute({
    userId: "user-a",
    message: "Current request",
    conversationId: reflectedConversation,
    strategy: "plan-and-execute",
    reflect: true,
  });
  const reactPrompt = reactInputs[0]?.question;
  const reflectedPrompt = planInputs[0]?.question;

  assert.ok(reactPrompt);
  assert.equal(reflectedPrompt, reactPrompt);
  assert.ok(reactPrompt.startsWith("Responda de forma concisa"));
  assert.ok(reactPrompt.includes(`Resumo da conversa:\n${summary}`));
  assert.ok(reactPrompt.includes("user: latest history entry"));
  assert.equal(reactPrompt.includes("old history entry"), false);
  assert.equal(reactPrompt.includes("middle history entry"), false);
  assert.ok(reactPrompt.includes("- [2] Highest-ranked fact"));
  assert.equal(reactPrompt.includes("Low-ranked fact"), false);
  assert.ok(reactPrompt.endsWith("Solicitação do usuário: Current request"));
  assert.ok(
    reactPrompt.indexOf("Resumo da conversa:") <
      reactPrompt.indexOf("Histórico recente da conversa:"),
  );
  assert.ok(
    reactPrompt.indexOf("Histórico recente da conversa:") <
      reactPrompt.indexOf("Memórias relevantes do usuário:"),
  );
  assert.ok(
    reactPrompt.indexOf("Memórias relevantes do usuário:") <
      reactPrompt.indexOf("Solicitação do usuário:"),
  );
  assert.equal(
    (await conversations.getSummary(reactConversation))?.summary,
    summary,
  );
  assert.equal(reactResult.metrics.contextBreakdown.instructions, 33);
  assert.equal(
    reactResult.metrics.contextBreakdown.memories,
    estimateTokens("Memórias relevantes do usuário:\n- [2] Highest-ranked fact"),
  );
  assert.equal(reflectedResult.metrics.contextBreakdown.history > 200, true);
});

test("a late routing decision cannot start a strategy after timeout", async (context) => {
  const inputs: StrategyInput[] = [];
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const service = createChatService({
    conversations,
    memory: memoryStore(),
    strategies: registry(fakeStrategy("react", inputs)),
    timeoutMs: 10,
    async router() {
      await new Promise(resolve => setTimeout(resolve, 30));
      return { parsed: { route: "react", reason: "Consulta direta." }, promptTokens: 1 };
    },
  });
  await assert.rejects(service.execute({ userId: "a", message: "Check alerts" }), ChatTimeoutError);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(inputs, []);
});

class TurnTestModel extends BaseChatModel {
  constructor(
    private readonly options: {
      failInvoke?: boolean;
      failStructured?: boolean;
      text?: string;
      structured?: Record<string, unknown>;
    },
  ) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return "turn-test-model";
  }

  override bindTools(_tools: BindToolsInput[]) {
    return RunnableLambda.from(async () => {
      if (this.options.failInvoke) {
        throw new Error("primary invoke failed");
      }
      return new AIMessageChunk({ content: this.options.text ?? "Answer." });
    });
  }

  override withStructuredOutput<
    RunOutput extends Record<string, unknown> = Record<string, unknown>,
  >(_schema: unknown, config?: { includeRaw?: boolean }) {
    return RunnableLambda.from(async () => {
      if (this.options.failStructured) {
        throw new Error("primary structured failed");
      }
      const parsed = (this.options.structured ?? {
        route: "react",
        reason: "Consulta direta.",
      }) as RunOutput;
      return config?.includeRaw
        ? { raw: new AIMessage({ content: "{}" }), parsed }
        : parsed;
    }) as ReturnType<BaseChatModel["withStructuredOutput"]>;
  }

  async _generate(): Promise<ChatResult> {
    if (this.options.failInvoke) {
      throw new Error("primary summary failed");
    }
    const text = this.options.text ?? "- Resumo.";
    return {
      generations: [{ message: new AIMessageChunk({ content: text }), text }],
    };
  }
}

test("chat service reports primary modelUsed without fallback and keeps background learning fallbacks isolated", async (context) => {
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  let learningCompleted!: () => void;
  const learningDone = new Promise<void>((resolve) => {
    learningCompleted = resolve;
  });

  const turnModelFactory = () =>
    createModel(
      {
        OPENROUTER_API_KEY: "test-key",
        OPENROUTER_MODEL: "primary/model",
        OPENROUTER_MODEL_FALLBACK: "fallback/model",
      },
      {
        maxPrimaryAttempts: 1,
        clientFactory: (name) =>
          name === "primary/model"
            ? new TurnTestModel({ text: "Primary answer." })
            : new TurnTestModel({ text: "Reserve answer." }),
      },
    );

  const learningReflector = createLearningReflector({
    modelFactory: () =>
      createModel(
        {
          OPENROUTER_API_KEY: "test-key",
          OPENROUTER_MODEL: "primary/model",
          OPENROUTER_MODEL_FALLBACK: "fallback/model",
        },
        {
          maxPrimaryAttempts: 1,
          clientFactory: (name) =>
            name === "primary/model"
              ? new TurnTestModel({ failStructured: true })
              : new TurnTestModel({
                  structured: { hasLearning: true, fact: "Prefere resumos curtos." },
                }),
        },
      ),
    memory: {
      async remember() {
        learningCompleted();
        return true;
      },
      async recall() {
        return [];
      },
      async forget() {
        return false;
      },
    },
  });

  const service = new ChatService({
    modelFactory: turnModelFactory,
    strategies: registry(
      createReactStrategy({ modelFactory: turnModelFactory, tools: [] }),
    ),
    conversations,
    memory: memoryStore(),
    summarizer: createConversationSummarizer({ modelFactory: turnModelFactory }),
    learningReflector,
  });

  const result = await service.execute({
    userId: "user-a",
    message: "Eu prefiro resumos curtos.",
  });
  await learningDone;

  assert.equal(result.answer, "Primary answer.");
  assert.equal(result.metrics.modelUsed, "primary/model");
  assert.equal(result.trace.some((event) => event.type === "fallback"), false);
});

test("chat service reports reserve modelUsed and context fallback event when summarization or strategy uses reserve", async (context) => {
  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());
  const conversationId = await conversations.create();
  for (let index = 1; index <= 16; index += 1) {
    await conversations.append(
      conversationId,
      index % 2 === 0 ? "assistant" : "user",
      `history-${index}`,
    );
  }

  const summarizerFactory = () =>
    createModel(
      {
        OPENROUTER_API_KEY: "test-key",
        OPENROUTER_MODEL: "primary/model",
        OPENROUTER_MODEL_FALLBACK: "fallback/model",
      },
      {
        maxPrimaryAttempts: 1,
        clientFactory: (name) =>
          name === "primary/model"
            ? new TurnTestModel({ failInvoke: true })
            : new TurnTestModel({ text: "- Resumo pelo reserva." }),
      },
    );
  const primaryOnlyFactory = () =>
    createModel(
      {
        OPENROUTER_API_KEY: "test-key",
        OPENROUTER_MODEL: "primary/model",
        OPENROUTER_MODEL_FALLBACK: "fallback/model",
      },
      {
        maxPrimaryAttempts: 1,
        clientFactory: () => new TurnTestModel({ text: "Primary strategy answer." }),
      },
    );

  const service = new ChatService({
    modelFactory: primaryOnlyFactory,
    strategies: registry(
      createReactStrategy({ modelFactory: primaryOnlyFactory, tools: [] }),
    ),
    conversations,
    memory: memoryStore(),
    summarizer: createConversationSummarizer({ modelFactory: summarizerFactory }),
    learningReflector: idleLearningReflector,
  });

  const result = await service.execute({
    userId: "user-a",
    conversationId,
    message: "O que está pendente?",
  });

  assert.equal(result.answer, "Primary strategy answer.");
  assert.equal(result.metrics.modelUsed, "fallback/model");
  assert.deepEqual(
    result.trace.map((event) => [event.type, event.node]),
    [
      ["fallback", "context"],
      ["summarize", "context"],
      ["context", "context"],
      ["route", "router"],
      ["answer", "response"],
    ],
  );
});

test("chat service propagates ModelUnavailableError from summarization, routing, or strategy without saving an assistant reply", async (context) => {
  const failingFactory = () =>
    createModel(
      {
        OPENROUTER_API_KEY: "test-key",
        OPENROUTER_MODEL: "primary/model",
        OPENROUTER_MODEL_FALLBACK: "fallback/model",
      },
      {
        maxPrimaryAttempts: 1,
        maxFallbackAttempts: 1,
        clientFactory: () =>
          new TurnTestModel({ failInvoke: true, failStructured: true }),
      },
    );
  const okFactory = () =>
    createModel(
      {
        OPENROUTER_API_KEY: "test-key",
        OPENROUTER_MODEL: "primary/model",
        OPENROUTER_MODEL_FALLBACK: "fallback/model",
      },
      {
        maxPrimaryAttempts: 1,
        maxFallbackAttempts: 1,
        clientFactory: () => new TurnTestModel({ text: "Ok." }),
      },
    );

  const conversations = new SqliteConversationStore(":memory:");
  context.after(() => conversations.close());

  // 1. Failure in router / strategy
  const routerFailingService = new ChatService({
    modelFactory: failingFactory,
    strategies: registry(
      createReactStrategy({ modelFactory: failingFactory, tools: [] }),
    ),
    conversations,
    memory: memoryStore(),
    summarizer: createConversationSummarizer({ modelFactory: okFactory }),
    learningReflector: idleLearningReflector,
  });
  const convA = await conversations.create();
  await assert.rejects(
    routerFailingService.execute({
      userId: "user-a",
      conversationId: convA,
      message: "Check alerts",
    }),
    ModelUnavailableError,
  );
  assert.deepEqual(
    (await conversations.lastMessages(convA, 10))?.map(({ role }) => role),
    ["user"],
  );

  // 2. Failure in summarization
  const convB = await conversations.create();
  for (let index = 1; index <= 16; index += 1) {
    await conversations.append(
      convB,
      index % 2 === 0 ? "assistant" : "user",
      `msg-${index}`,
    );
  }
  const summaryFailingService = new ChatService({
    modelFactory: okFactory,
    strategies: registry(
      createReactStrategy({ modelFactory: okFactory, tools: [] }),
    ),
    conversations,
    memory: memoryStore(),
    summarizer: createConversationSummarizer({ modelFactory: failingFactory }),
    learningReflector: idleLearningReflector,
  });
  await assert.rejects(
    summaryFailingService.execute({
      userId: "user-a",
      conversationId: convB,
      message: "Summarize and answer",
    }),
    ModelUnavailableError,
  );
  assert.equal(await conversations.getSummary(convB), null);
  assert.equal(
    (await conversations.lastMessages(convB, 1))?.[0]?.role,
    "user",
  );
});

test("chat service preserves a supplied requestId or generates a unique one per turn", async (t) => {
  const conversations = new SqliteConversationStore(":memory:");
  t.after(() => conversations.close());
  const service = createChatService({
    strategies: registry(fakeStrategy("react", [])),
    conversations,
    memory: memoryStore(),
  });

  const explicit = await service.execute({
    requestId: "req-explicit-001",
    userId: "user-a",
    message: "First turn",
  });
  const generatedFirst = await service.execute({
    userId: "user-a",
    conversationId: explicit.conversationId,
    message: "Second turn",
  });
  const generatedSecond = await service.execute({
    userId: "user-a",
    conversationId: explicit.conversationId,
    message: "Third turn",
  });

  assert.equal(explicit.requestId, "req-explicit-001");
  const firstId = generatedFirst.requestId;
  const secondId = generatedSecond.requestId;
  assert.equal(typeof firstId, "string");
  assert.equal(typeof secondId, "string");
  assert.ok(firstId.trim().length > 0);
  assert.ok(secondId.trim().length > 0);
  assert.notEqual(firstId, secondId);
  assert.notEqual(firstId, explicit.conversationId);
});

test("chat service persists completed request metrics and full trace, skips failed turns, and aborts reply commit on trace store failure", async (t) => {
  const conversations = new SqliteConversationStore(":memory:");
  t.after(() => conversations.close());
  const requests = new MemoryRequestTraceStore();
  const fixedDate = new Date("2026-12-17T05:10:00.000Z");

  const service = createChatService({
    primaryModel: "openai/gpt-4o-mini",
    strategies: registry(fakeStrategy("react", [])),
    conversations,
    memory: memoryStore(),
    requests,
    now: () => fixedDate,
  });

  const completed = await service.execute({
    requestId: "req-persisted-1",
    userId: "operator-1",
    message: "Check active alerts",
  });

  const stored = await requests.getById("req-persisted-1");
  assert.ok(stored);
  assert.equal(stored.requestId, "req-persisted-1");
  assert.equal(stored.conversationId, completed.conversationId);
  assert.equal(stored.userId, "operator-1");
  assert.equal(stored.route, "react");
  assert.equal(stored.status, "ok");
  assert.equal(stored.createdAt, "2026-12-17T05:10:00.000Z");
  assert.deepEqual(stored.metrics, completed.metrics);
  assert.deepEqual(stored.trace, completed.trace);

  // Failed turns do not save records
  await assert.rejects(
    service.execute({
      requestId: "req-unknown-strategy",
      userId: "operator-1",
      strategy: "nonexistent",
      message: "Should fail 422",
    }),
    UnknownStrategyError,
  );
  assert.equal(await requests.getById("req-unknown-strategy"), null);

  await assert.rejects(
    service.execute({
      requestId: "req-missing-conv",
      userId: "operator-1",
      conversationId: "missing-conv-id",
      message: "Should fail 404",
    }),
    ConversationNotFoundError,
  );
  assert.equal(await requests.getById("req-missing-conv"), null);

  // Store write failure throws RequestTracePersistenceError before assistant reply is committed
  const failingStoreService = createChatService({
    strategies: registry(fakeStrategy("react", [])),
    conversations,
    memory: memoryStore(),
    requests: {
      async save() {
        throw new Error("disk full");
      },
      async getById() {
        return null;
      },
      async listSince() {
        return [];
      },
    },
  });

  await assert.rejects(
    failingStoreService.execute({
      requestId: "req-disk-full",
      userId: "operator-1",
      conversationId: completed.conversationId,
      message: "Turn whose trace write fails",
    }),
    RequestTracePersistenceError,
  );
  assert.equal(
    (await conversations.lastMessages(completed.conversationId, 10))?.length,
    3,
  );

  // Runtime execution failure (5xx) records status: "error" for /stats aggregation
  const crashingStrategy: ReasoningStrategy = {
    name: "react",
    async run() {
      throw new ModelUnavailableError(new Error("both models down"));
    },
  };
  const runtimeFailureService = createChatService({
    strategies: registry(crashingStrategy),
    conversations,
    memory: memoryStore(),
    requests,
    now: () => fixedDate,
  });
  await assert.rejects(
    runtimeFailureService.execute({
      requestId: "req-runtime-503",
      userId: "operator-1",
      strategy: "react",
      message: "Trigger 503 during strategy run",
    }),
    ModelUnavailableError,
  );
  const recordedError = await requests.getById("req-runtime-503");
  assert.ok(recordedError);
  assert.equal(recordedError.status, "error");
  assert.equal(recordedError.route, "react");
  assert.equal(recordedError.userId, "operator-1");
  assert.equal(recordedError.metrics.promptTokens, null);
  assert.equal(recordedError.metrics.modelUsed, null);
  assert.ok(recordedError.metrics.latencyMs >= 0);
  assert.deepEqual(recordedError.trace, []);
});

test("chat service logs 1 metadata-only JSON line per trace event on success and zero lines on failed turns", async (t) => {
  const conversations = new SqliteConversationStore(":memory:");
  t.after(() => conversations.close());
  const logLines: string[] = [];
  const logger: TraceLogger = createTraceLogger({
    now: () => new Date("2026-12-17T05:20:00.000Z"),
    writeLine: (line) => logLines.push(line),
  });

  const service = createChatService({
    strategies: registry(fakeStrategy("react", [])),
    conversations,
    memory: memoryStore(),
    logger,
  });

  const completed = await service.execute({
    requestId: "req-logged-turn",
    userId: "operator-1",
    message: "SECRET_USER_PROMPT_DO_NOT_LOG",
  });

  assert.equal(logLines.length, completed.trace.length);
  const parsedLines = logLines.map((line) => {
    assert.doesNotMatch(
      line,
      /SECRET_USER_PROMPT_DO_NOT_LOG|react answer|Consulta direta/,
    );
    return JSON.parse(line) as Record<string, unknown>;
  });
  assert.deepEqual(
    parsedLines,
    completed.trace.map((event) => ({
      timestamp: "2026-12-17T05:20:00.000Z",
      requestId: "req-logged-turn",
      conversationId: completed.conversationId,
      sequence: event.sequence,
      node: event.node,
      type: event.type,
    })),
  );

  logLines.length = 0;
  await assert.rejects(
    service.execute({
      requestId: "req-failed-no-logs",
      userId: "operator-1",
      conversationId: "nonexistent-conv",
      message: "Should fail 404 without event logs",
    }),
    ConversationNotFoundError,
  );
  assert.deepEqual(logLines, []);
});
