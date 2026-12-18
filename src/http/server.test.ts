import type { TraceEvent } from "../agents/types.js";
import { AIMessage, AIMessageChunk } from "@langchain/core/messages";
import { BaseChatModel, type BindToolsInput } from "@langchain/core/language_models/chat_models";
import type { ChatResult } from "@langchain/core/outputs";
import { RunnableLambda } from "@langchain/core/runnables";
import { createModel } from "../agents/model.js";
import { createReactStrategy } from "../agents/react.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import test from "node:test";
import type {
  ReasoningStrategy,
  StrategyInput,
  StrategyResult,
} from "../agents/types.js";
import type { MemoryStore } from "../memory/memory-store.js";
import type { ConversationMessage } from "../store/conversation-store.js";
import type { RequestTraceStore } from "../store/request-trace-store.js";
import { createTraceLogger, type TraceLogger } from "../obs/logger.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { SqliteRequestTraceStore } from "../store/sqlite-request-trace-store.js";
import {
  createChatApp,
  parsePort,
  type ChatAppDependencies,
} from "./server.js";

interface RunningTestServer {
  baseUrl: string;
  close(): Promise<void>;
}

type LearningReflectorStub = {
  reflect(userId: string, message: string): Promise<void>;
};

type SummarizerStub = {
  summarize(input: {
    previousSummary: string | null;
    messages: readonly ConversationMessage[];
  }): Promise<{ summary: string; promptTokens: number | null }>;
};

const idleLearningReflector: LearningReflectorStub = {
  async reflect() {},
};

function emptyMemoryStore(): MemoryStore {
  return {
    async remember() {
      return true;
    },
    async recall() {
      return [];
    },
    async forget() {
      return false;
    },
  };
}

async function listen(
  dependencies: Omit<
    ChatAppDependencies,
    "conversations" | "memory" | "learningReflector" | "summarizer"
  > & {
    memory?: MemoryStore;
    learningReflector?: LearningReflectorStub;
    summarizer?: SummarizerStub;
  },
  prepareConversations?: (
    conversations: SqliteConversationStore,
  ) => Promise<void>,
): Promise<RunningTestServer> {
  const conversations = new SqliteConversationStore(":memory:");
  const {
    memory = emptyMemoryStore(),
    learningReflector = idleLearningReflector,
    summarizer = {
      async summarize() {
        throw new Error("Unexpected conversation summarization");
      },
    },
    ...chatDependencies
  } = dependencies;
  await prepareConversations?.(conversations);
  const app = createChatApp({
    router: async () => ({ parsed: { route: "react", reason: "Consulta direta." }, promptTokens: 0 }),
    ...chatDependencies,
    memory,
    learningReflector,
    summarizer,
    conversations,
  });
  const server = createServer(app);
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  const address = server.address();

  if (!address || typeof address === "string") {
    throw new Error("Test HTTP server did not bind to a TCP address");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    async close() {
      try {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) {
              reject(error);
              return;
            }
            resolve();
          });
        });
      } finally {
        conversations.close();
      }
    },
  };
}

test("chat endpoint responds while learning is still pending", async () => {
  const strategy = fakeStrategy("react", []);
  let releaseLearning!: () => void;
  let reflectionStarted = false;
  const pendingLearning = new Promise<void>((resolve) => {
    releaseLearning = resolve;
  });
  const server = await listen({
    strategies: new Map([[strategy.name, strategy]]),
    learningReflector: {
      async reflect() {
        reflectionStarted = true;
        return pendingLearning;
      },
    },
  });
  const controller = new AbortController();
  let timeout: NodeJS.Timeout | undefined;

  try {
    const response = await Promise.race([
      fetch(`${server.baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: "I prefer concise incident summaries.",
          userId: "user-a",
        }),
        signal: controller.signal,
      }),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error("HTTP response waited for background learning")),
          500,
        );
      }),
    ]);

    assert.equal(response.status, 200);
    assert.equal((await response.json()).answer, "deterministic answer");
    assert.equal(reflectionStarted, true);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
    releaseLearning();
    controller.abort();
    await server.close();
  }
});

function fakeStrategy(
  name: ReasoningStrategy["name"],
  inputs: StrategyInput[],
): ReasoningStrategy {
  return {
    name,
    async run(input): Promise<StrategyResult> {
      inputs.push(input);
      return {
        answer: "deterministic answer",
        trace: [
          { node: "react", type: "answer", sequence: 1, content: "deterministic answer" },
        ],
        metrics: { llmCalls: 1, latencyMs: 2, promptTokens: null },
      };
    },
  };
}

test("chat endpoint returns concise output by default and can include trace without external services", async () => {
  const inputs: StrategyInput[] = [];
  const react = fakeStrategy("react", inputs);
  let reflectionCalls = 0;
  const server = await listen({
    strategies: new Map([[react.name, react]]),
    reflectionFactory(strategy) {
      reflectionCalls += 1;
      return {
        name: `reflect:${strategy.name}`,
        async run(input) {
          return strategy.run(input);
        },
      };
    },
  });

  try {
    const defaultResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Check active alerts",
        userId: "user-a",
      }),
    });

    assert.equal(defaultResponse.status, 200);
    const defaultBody = await defaultResponse.json();
    assert.equal("trace" in defaultBody, false);
    assert.equal(defaultBody.answer, "deterministic answer");
    assert.equal(typeof defaultBody.conversationId, "string");
    assert.ok(Number.isFinite(defaultBody.metrics.latencySeconds));
    assert.deepEqual(defaultBody.metrics, {
      llmCalls: 2,
      latencySeconds: defaultBody.metrics.latencySeconds,
      historyMessages: 0,
      promptTokens: null,
      modelUsed: null,
      contextBreakdown: {
        instructions: 33,
        memories: 0,
        history: 0,
        userMessage: 11,
      },
    });
    assert.equal(reflectionCalls, 0);

    const reflectedResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Check active alerts",
        userId: "user-a",
        strategy: "react",
        reflect: true,
        includeTrace: true,
      }),
    });

    assert.equal(reflectedResponse.status, 200);
    const reflectedBody = await reflectedResponse.json();
    assert.equal(reflectedBody.answer, "deterministic answer");
    assert.equal(typeof reflectedBody.conversationId, "string");
    assert.deepEqual(reflectedBody.trace.map((e: TraceEvent) => [e.type, e.node]), [
      ["context", "context"],
      ["route", "router"],
      ["answer", "response"],
    ]);
    assert.equal(reflectedBody.trace.at(-2).source, "override");
    assert.equal(reflectedBody.trace.at(-2).route, "react");
    assert.ok(Number.isFinite(reflectedBody.metrics.latencySeconds));
    assert.deepEqual(reflectedBody.metrics, {
      llmCalls: 1,
      latencySeconds: reflectedBody.metrics.latencySeconds,
      historyMessages: 0,
      promptTokens: null,
      modelUsed: null,
      contextBreakdown: {
        instructions: 33,
        memories: 0,
        history: 0,
        userMessage: 11,
      },
    });
    assert.equal(reflectionCalls, 1);
    assert.equal(inputs.length, 2);
    assert.equal(
      inputs.every(
        ({ question, maxIterations }) =>
          question.includes("Solicitação do usuário: Check active alerts") &&
          question.toLowerCase().includes("responda de forma concisa") &&
          maxIterations === 8,
      ),
      true,
    );
  } finally {
    await server.close();
  }
});

test("chat endpoint exposes committed summarize events only in opted-in traces", async () => {
  const strategy = fakeStrategy("react", []);
  let conversationId = "";
  let summarizeCalls = 0;
  const server = await listen(
    {
      strategies: new Map([[strategy.name, strategy]]),
      summarizer: {
        async summarize() {
          summarizeCalls += 1;
          return { summary: "Known decisions and pending work.", promptTokens: 6 };
        },
      },
    },
    async (conversations) => {
      conversationId = await conversations.create();
      for (let index = 1; index <= 16; index += 1) {
        await conversations.append(
          conversationId,
          index % 2 === 0 ? "assistant" : "user",
          `history-${index}`,
        );
      }
    },
  );

  try {
    const summarizedResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "What remains open?",
        userId: "user-a",
        conversationId,
        includeTrace: true,
      }),
    });

    assert.equal(summarizedResponse.status, 200);
    const summarizedBody = await summarizedResponse.json();
    assert.deepEqual(summarizedBody.trace.map((e: TraceEvent) => [e.type, e.node]), [
      ["summarize", "context"],
      ["context", "context"],
      ["route", "router"],
      ["answer", "response"],
    ]);
    assert.equal(summarizedBody.trace.at(-2).source, "automatic");
    assert.equal(summarizedBody.trace.at(-2).route, "react");

    const ordinaryResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "A new conversation",
        userId: "user-a",
        includeTrace: true,
      }),
    });

    assert.equal(ordinaryResponse.status, 200);
    const ordinaryBody = await ordinaryResponse.json();
    assert.deepEqual(ordinaryBody.trace.map((e: TraceEvent) => [e.type, e.node]), [
      ["context", "context"],
      ["route", "router"],
      ["answer", "response"],
    ]);
    assert.equal(ordinaryBody.trace.at(-2).source, "automatic");
    assert.equal(ordinaryBody.trace.at(-2).route, "react");
    assert.equal(summarizeCalls, 1);
  } finally {
    await server.close();
  }
});

test("chat endpoint returns 503 without a summarize event when summary generation fails", async () => {
  const strategy = fakeStrategy("react", []);
  let conversations!: SqliteConversationStore;
  let conversationId = "";
  const server = await listen(
    {
      strategies: new Map([[strategy.name, strategy]]),
      summarizer: {
        async summarize() {
          throw new Error("private provider diagnostic");
        },
      },
    },
    async (store) => {
      conversations = store;
      conversationId = await store.create();
      for (let index = 1; index <= 16; index += 1) {
        await store.append(
          conversationId,
          index % 2 === 0 ? "assistant" : "user",
          `history-${index}`,
        );
      }
    },
  );

  try {
    const response = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Summarize prior work",
        userId: "user-a",
        conversationId,
        includeTrace: true,
      }),
    });

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.deepEqual(body, {
      error: {
        code: "CONVERSATION_SUMMARY_UNAVAILABLE",
        message: "Conversation summary is temporarily unavailable",
      },
    });
    assert.equal("trace" in body, false);
    assert.equal(await conversations.getSummary(conversationId), null);
  } finally {
    await server.close();
  }
});

test("HTTP port defaults to 3000 and rejects invalid values", () => {
  assert.equal(parsePort({}), 3000);
  assert.equal(parsePort({ PORT: "4100" }), 4100);
  assert.throws(() => parsePort({ PORT: "0" }));
});

test("memory endpoint stores user facts and reports duplicates", async () => {
  const remembered: Array<{ userId: string; fact: string }> = [];
  const memory: MemoryStore = {
    async remember(userId, fact) {
      remembered.push({ userId, fact });
      return remembered.length === 1;
    },
    async recall() {
      return [];
    },
    async forget() {
      return false;
    },
  };
  const server = await listen({
    strategies: new Map(),
    memory,
  });

  try {
    const firstResponse = await fetch(`${server.baseUrl}/memories`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "u-42",
        fact: "prefere os alertas críticos primeiro",
      }),
    });

    assert.equal(firstResponse.status, 201);
    assert.deepEqual(await firstResponse.json(), { remembered: true });

    const duplicateResponse = await fetch(`${server.baseUrl}/memories`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "u-42",
        fact: "prefere os alertas críticos primeiro",
      }),
    });

    assert.equal(duplicateResponse.status, 200);
    assert.deepEqual(await duplicateResponse.json(), { remembered: false });
    assert.deepEqual(remembered, [
      { userId: "u-42", fact: "prefere os alertas críticos primeiro" },
      { userId: "u-42", fact: "prefere os alertas críticos primeiro" },
    ]);
  } finally {
    await server.close();
  }
});

test("memory endpoint validates input and reports storage failures", async () => {
  const memory: MemoryStore = {
    async remember() {
      throw new Error("private storage detail");
    },
    async recall() {
      return [];
    },
    async forget() {
      return false;
    },
  };
  const server = await listen({
    strategies: new Map(),
    memory,
  });

  try {
    for (const body of [
      {},
      { userId: "u-42", fact: " " },
      { userId: "", fact: "valid fact" },
    ]) {
      const response = await fetch(`${server.baseUrl}/memories`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

      assert.equal(response.status, 400);
      assert.ok(Array.isArray((await response.json() as { issues: unknown[] }).issues));
    }

    const response = await fetch(`${server.baseUrl}/memories`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "u-42", fact: "valid fact" }),
    });

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: {
        code: "MEMORY_UNAVAILABLE",
        message: "Memory is temporarily unavailable",
      },
    });
  } finally {
    await server.close();
  }
});

test("chat endpoint reports Zod issues for invalid request bodies", async () => {
  const strategy = fakeStrategy("react", []);
  const server = await listen({
    strategies: new Map([[strategy.name, strategy]]),
  });

  try {
    for (const body of [
      {},
      { message: "Check alerts" },
      { message: "Check alerts", userId: "  " },
      { message: "   ", userId: "user-a" },
      { message: 4, userId: "user-a" },
      { message: "Check alerts", userId: "user-a", reflect: "yes" },
      { message: "Check alerts", userId: "user-a", includeTrace: "yes" },
    ]) {
      const response = await fetch(`${server.baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

      assert.equal(response.status, 400);
      const result: unknown = await response.json();
      assert.ok(
        result !== null &&
          typeof result === "object" &&
          "issues" in result &&
          Array.isArray(result.issues) &&
          result.issues.length > 0,
      );
    }

    const malformedResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{invalid-json",
    });

    assert.equal(malformedResponse.status, 400);
    const malformedResult: unknown = await malformedResponse.json();
    assert.ok(
      malformedResult !== null &&
        typeof malformedResult === "object" &&
        "issues" in malformedResult &&
        Array.isArray(malformedResult.issues),
    );
  } finally {
    await server.close();
  }
});

test("unknown strategies return 422 without invoking a strategy", async () => {
  const inputs: StrategyInput[] = [];
  const strategy = fakeStrategy("react", inputs);
  const server = await listen({
    strategies: new Map([[strategy.name, strategy]]),
  });

  try {
    const response = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Check alerts",
        userId: "user-a",
        strategy: "unknown",
      }),
    });

    assert.equal(response.status, 422);
    assert.deepEqual(await response.json(), {
      error: { code: "UNKNOWN_STRATEGY", message: "Unknown strategy" },
    });
    assert.deepEqual(inputs, []);
  } finally {
    await server.close();
  }
});

test("unexpected strategy failures return a generic 500 response", async () => {
  const failingStrategy: ReasoningStrategy = {
    name: "react",
    async run() {
      throw new Error("private diagnostic detail");
    },
  };
  const server = await listen({
    strategies: new Map([[failingStrategy.name, failingStrategy]]),
  });

  try {
    const response = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Check alerts",
        userId: "user-a",
      }),
    });
    const body = await response.text();

    assert.equal(response.status, 500);
    assert.equal(
      body,
      JSON.stringify({
        error: {
          code: "INTERNAL_ERROR",
          message: "Internal server error",
        },
      }),
    );
    assert.doesNotMatch(body, /private diagnostic detail/);
  } finally {
    await server.close();
  }
});

test("chat endpoint exposes the real prompt token total or null", async () => {
  let promptTokens: number | null = 23;
  const strategy: ReasoningStrategy = {
    name: "react",
    async run(): Promise<StrategyResult> {
      return {
        answer: "deterministic answer",
        trace: [
          { node: "react", type: "answer", sequence: 1, content: "deterministic answer" },
        ],
        metrics: { llmCalls: 1, latencyMs: 2, promptTokens },
      };
    },
  };
  const server = await listen({
    strategies: new Map([[strategy.name, strategy]]),
  });

  try {
    for (const expected of [23, null]) {
      promptTokens = expected;
      const response = await fetch(`${server.baseUrl}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: "Check alerts",
          userId: "user-a",
        }),
      });

      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.metrics.promptTokens, expected);
      assert.deepEqual(body.metrics.contextBreakdown, {
        instructions: 33,
        memories: 0,
        history: 0,
        userMessage: 9,
      });
    }
  } finally {
    await server.close();
  }
});

test("chat endpoint returns 504 when a strategy exceeds the configured deadline", async () => {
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
  const server = await listen({
    strategies: new Map([[slowStrategy.name, slowStrategy]]),
    timeoutMs: 5,
  });

  try {
    const response = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Check alerts",
        userId: "user-a",
      }),
    });

    assert.equal(response.status, 504);
    assert.deepEqual(await response.json(), {
      error: { code: "CHAT_TIMEOUT", message: "Chat execution timed out" },
    });
  } finally {
    await server.close();
  }
});

test("chat endpoint creates and resumes conversations and rejects unknown identifiers", async () => {
  const inputs: StrategyInput[] = [];
  const react = fakeStrategy("react", inputs);
  const server = await listen({
    strategies: new Map([[react.name, react]]),
  });

  try {
    const firstResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "First request",
        userId: "user-a",
      }),
    });
    assert.equal(firstResponse.status, 200);
    const firstBody = await firstResponse.json();
    assert.ok(
      firstBody !== null &&
        typeof firstBody === "object" &&
        "conversationId" in firstBody &&
        typeof firstBody.conversationId === "string",
    );
    const conversationId = (
      firstBody as { conversationId: string }
    ).conversationId;

    const resumedResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Second request",
        userId: "user-a",
        conversationId,
      }),
    });
    assert.equal(resumedResponse.status, 200);
    const resumedBody = await resumedResponse.json();
    assert.ok(
      resumedBody !== null &&
        typeof resumedBody === "object" &&
        "conversationId" in resumedBody &&
        resumedBody.conversationId === conversationId,
    );
    assert.equal(resumedBody.metrics.historyMessages, 2);

    const unknownResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Unknown history",
        userId: "user-a",
        conversationId: "unknown",
      }),
    });
    assert.equal(unknownResponse.status, 404);
    assert.deepEqual(await unknownResponse.json(), {
      error: {
        code: "CONVERSATION_NOT_FOUND",
        message: "Conversation not found",
      },
    });
    assert.equal(inputs.length, 2);
    assert.match(inputs[1]?.question ?? "", /First request/);
  } finally {
    await server.close();
  }
});

test("chat endpoint rejects a blank conversation identifier", async () => {
  const strategy = fakeStrategy("react", []);
  const server = await listen({
    strategies: new Map([[strategy.name, strategy]]),
  });

  try {
    const response = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Invalid identifier",
        userId: "user-a",
        conversationId: "  ",
      }),
    });

    assert.equal(response.status, 400);
    assert.ok(Array.isArray((await response.json() as { issues: unknown[] }).issues));
  } finally {
    await server.close();
  }
});

test("chat endpoint scopes recalled facts by user and reports memory failures", async () => {
  const inputs: StrategyInput[] = [];
  const strategy = fakeStrategy("react", inputs);
  const memory: MemoryStore = {
    async remember() {
      return true;
    },
    async recall(userId) {
      if (userId === "user-error") {
        throw new Error("private storage detail");
      }
      if (userId === "user-a") {
        return [
          {
            id: 1,
            fact: "The production workload is hosted in Montreal.",
            createdAt: "2026-01-01T00:00:00.000Z",
            score: 0.8,
          },
        ];
      }
      return [];
    },
    async forget() {
      return false;
    },
  };
  const server = await listen({
    strategies: new Map([[strategy.name, strategy]]),
    memory,
  });

  try {
    const firstResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Which city runs production?",
        userId: "user-a",
      }),
    });
    assert.equal(firstResponse.status, 200);
    assert.match(
      inputs[0]?.question ?? "",
      /The production workload is hosted in Montreal\./,
    );

    const secondResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Which city runs production?",
        userId: "user-b",
      }),
    });
    assert.equal(secondResponse.status, 200);
    assert.doesNotMatch(
      inputs[1]?.question ?? "",
      /The production workload is hosted in Montreal\./,
    );

    const failedResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Do not run the strategy",
        userId: "user-error",
      }),
    });
    assert.equal(failedResponse.status, 503);
    assert.deepEqual(await failedResponse.json(), {
      error: {
        code: "MEMORY_UNAVAILABLE",
        message: "Memory is temporarily unavailable",
      },
    });
    assert.equal(inputs.length, 2);
  } finally {
    await server.close();
  }
});

class HttpResilienceFakeModel extends BaseChatModel {
  constructor(
    private readonly fail: boolean,
    private readonly answer: string,
  ) {
    super({ disableStreaming: true });
  }

  _llmType(): string {
    return "http-resilience-fake";
  }

  override bindTools(_tools: BindToolsInput[]) {
    return RunnableLambda.from(async () => {
      if (this.fail) {
        throw new Error("primary unavailable sk-secret-12345678901234567890");
      }
      return new AIMessageChunk({ content: this.answer });
    });
  }

  override withStructuredOutput() {
    return RunnableLambda.from(async () => {
      if (this.fail) {
        throw new Error("primary router unavailable sk-secret-12345678901234567890");
      }
      return {
        raw: new AIMessage({ content: "{}" }),
        parsed: { route: "react", reason: "Consulta direta." },
      };
    }) as ReturnType<BaseChatModel["withStructuredOutput"]>;
  }

  async _generate(): Promise<ChatResult> {
    throw new Error("Unexpected _generate");
  }
}

test("chat endpoint reports modelUsed and includes sanitized fallback trace events only when opted in", async () => {
  const modelFactory = () =>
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
            ? new HttpResilienceFakeModel(true, "unused")
            : new HttpResilienceFakeModel(false, "Resposta via reserva."),
      },
    );
  const react = createReactStrategy({ modelFactory, tools: [] });
  const conversations = new SqliteConversationStore(":memory:");
  const app = createChatApp({
    primaryModel: "primary/model",
    modelFactory,
    strategies: new Map([[react.name, react]]),
    conversations,
    memory: emptyMemoryStore(),
    learningReflector: idleLearningReflector,
    summarizer: {
      async summarize() {
        throw new Error("Unexpected summarization");
      },
    },
  });
  const httpServer = createServer(app);
  const listening = once(httpServer, "listening");
  httpServer.listen(0, "127.0.0.1");
  await listening;
  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind test server");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const defaultRes = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId: "u-1", message: "Verifique alertas" }),
    });
    assert.equal(defaultRes.status, 200);
    const defaultBody = await defaultRes.json();
    assert.equal("trace" in defaultBody, false);
    assert.equal(defaultBody.metrics.modelUsed, "fallback/model");

    const tracedRes = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "u-1",
        message: "Verifique alertas",
        includeTrace: true,
      }),
    });
    assert.equal(tracedRes.status, 200);
    const tracedText = await tracedRes.text();
    assert.doesNotMatch(tracedText, /sk-secret/);
    const tracedBody = JSON.parse(tracedText);
    assert.equal(tracedBody.metrics.modelUsed, "fallback/model");
    assert.deepEqual(
      tracedBody.trace.map((e: TraceEvent) => [e.type, e.node]),
      [
        ["context", "context"],
        ["fallback", "router"],
        ["route", "router"],
        ["fallback", "react"],
        ["answer", "response"],
      ],
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      httpServer.close((err) => (err ? reject(err) : resolve())),
    );
    conversations.close();
  }
});

test("chat endpoint returns sanitized 503 MODEL_UNAVAILABLE when both primary and reserve models fail", async () => {
  const failingModelFactory = () =>
    createModel(
      {
        OPENROUTER_API_KEY: "sk-live-secret-token-value",
        OPENROUTER_MODEL: "primary/model",
        OPENROUTER_MODEL_FALLBACK: "fallback/model",
      },
      {
        maxPrimaryAttempts: 1,
        maxFallbackAttempts: 1,
        clientFactory: () => new HttpResilienceFakeModel(true, "unreachable"),
      },
    );
  const react = createReactStrategy({
    modelFactory: failingModelFactory,
    tools: [],
  });
  const conversations = new SqliteConversationStore(":memory:");
  const conversationId = await conversations.create();
  const app = createChatApp({
    primaryModel: "primary/model",
    modelFactory: failingModelFactory,
    strategies: new Map([[react.name, react]]),
    conversations,
    memory: emptyMemoryStore(),
    learningReflector: idleLearningReflector,
    summarizer: {
      async summarize() {
        throw new Error("Unexpected summarization");
      },
    },
  });
  const httpServer = createServer(app);
  const listening = once(httpServer, "listening");
  httpServer.listen(0, "127.0.0.1");
  await listening;
  const address = httpServer.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to bind test server");
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "u-1",
        conversationId,
        message: "Check alerts",
        includeTrace: true,
      }),
    });
    const rawBody = await response.text();

    assert.equal(response.status, 503);
    assert.doesNotMatch(rawBody, /sk-secret|sk-live-secret|primary router unavailable/);
    assert.deepEqual(JSON.parse(rawBody), {
      error: {
        code: "MODEL_UNAVAILABLE",
        message: "Language model is temporarily unavailable",
      },
    });
    assert.deepEqual(
      (await conversations.lastMessages(conversationId, 10))?.map(
        ({ role }) => role,
      ),
      ["user"],
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      httpServer.close((err) => (err ? reject(err) : resolve())),
    );
    conversations.close();
  }
});

test("POST /chat returns matching requestId in 200 body and X-Request-Id header and sets X-Request-Id on errors", async () => {
  const inputs: StrategyInput[] = [];
  const server = await listen({
    strategies: new Map([["react", fakeStrategy("react", inputs)]]),
  });

  try {
    const firstResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "user-a",
        message: "First correlated request",
      }),
    });
    assert.equal(firstResponse.status, 200);
    const firstHeaderId = firstResponse.headers.get("X-Request-id");
    const firstBody = await firstResponse.json();
    assert.equal(typeof firstBody.requestId, "string");
    assert.ok(firstBody.requestId.trim().length > 0);
    assert.equal(firstHeaderId, firstBody.requestId);
    assert.equal("trace" in firstBody, false);

    const secondResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "user-a",
        conversationId: firstBody.conversationId,
        message: "Second correlated request",
        includeTrace: true,
      }),
    });
    assert.equal(secondResponse.status, 200);
    const secondHeaderId = secondResponse.headers.get("x-request-id");
    const secondBody = await secondResponse.json();
    assert.equal(secondHeaderId, secondBody.requestId);
    assert.notEqual(secondBody.requestId, firstBody.requestId);
    assert.equal(Array.isArray(secondBody.trace), true);

    const malformedJsonResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{invalid-json",
    });
    assert.equal(malformedJsonResponse.status, 400);
    assert.ok(
      (malformedJsonResponse.headers.get("X-Request-Id") ?? "").trim().length > 0,
    );

    const notFoundConversationResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "user-a",
        conversationId: "missing-conversation",
        message: "Resume nonexistent",
      }),
    });
    assert.equal(notFoundConversationResponse.status, 404);
    assert.ok(
      (notFoundConversationResponse.headers.get("X-Request-Id") ?? "").trim()
        .length > 0,
    );
    assert.deepEqual(await notFoundConversationResponse.json(), {
      error: {
        code: "CONVERSATION_NOT_FOUND",
        message: "Conversation not found",
      },
    });
  } finally {
    await server.close();
  }
});

test("GET /requests/:id returns persisted request record and ordered trace even when includeTrace was false, and handles 400/404/503", async () => {
  const requests = new SqliteRequestTraceStore(":memory:");
  const inputs: StrategyInput[] = [];
  const server = await listen({
    primaryModel: "openai/gpt-4o-mini",
    strategies: new Map([["react", fakeStrategy("react", inputs)]]),
    requests,
  });

  try {
    const chatResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-audit",
        message: "Audit this execution",
        includeTrace: false,
      }),
    });
    assert.equal(chatResponse.status, 200);
    const chatBody = await chatResponse.json();
    assert.equal("trace" in chatBody, false);

    const getResponse = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(chatBody.requestId)}`,
    );
    assert.equal(getResponse.status, 200);
    const getBody = await getResponse.json();
    assert.equal(getBody.requestId, chatBody.requestId);
    assert.equal(getBody.conversationId, chatBody.conversationId);
    assert.equal(getBody.userId, "operator-audit");
    assert.equal(getBody.route, "react");
    assert.equal(getBody.status, "ok");
    assert.equal(typeof getBody.createdAt, "string");
    assert.deepEqual(getBody.metrics, chatBody.metrics);
    assert.deepEqual(
      getBody.trace.map((event: TraceEvent) => [
        event.sequence,
        event.node,
        event.type,
      ]),
      [
        [1, "context", "context"],
        [2, "router", "route"],
        [3, "response", "answer"],
      ],
    );

    // Failed /chat request produces X-Request-Id but is NOT persisted in /requests/:id
    const failedChatResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-audit",
        strategy: "unknown-route",
        message: "Will fail with 422",
      }),
    });
    assert.equal(failedChatResponse.status, 422);
    const failedRequestId = failedChatResponse.headers.get("X-Request-Id");
    assert.ok(failedRequestId);

    const missingFailedResponse = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(failedRequestId)}`,
    );
    assert.equal(missingFailedResponse.status, 404);
    assert.deepEqual(await missingFailedResponse.json(), {
      error: {
        code: "REQUEST_NOT_FOUND",
        message: "Request not found",
      },
    });

    const blankIdResponse = await fetch(`${server.baseUrl}/requests/%20%20`);
    assert.equal(blankIdResponse.status, 400);
    const blankIdBody = await blankIdResponse.json();
    assert.equal(Array.isArray(blankIdBody.issues), true);
  } finally {
    await server.close();
    requests.close();
  }

  // Broken store returns sanitized 503 REQUEST_TRACE_UNAVAILABLE
  const brokenStore: RequestTraceStore = {
    async save() {
      throw new Error("sqlite write locked: secret-path");
    },
    async getById() {
      throw new Error("sqlite read failed: secret-path");
    },
    async listSince() {
      throw new Error("sqlite stats query failed: secret-path");
    },
  };
  const brokenServer = await listen({
    strategies: new Map([["react", fakeStrategy("react", [])]]),
    requests: brokenStore,
  });

  try {
    const read503 = await fetch(`${brokenServer.baseUrl}/requests/req-123`);
    assert.equal(read503.status, 503);
    assert.deepEqual(await read503.json(), {
      error: {
        code: "REQUEST_TRACE_UNAVAILABLE",
        message: "Request trace is temporarily unavailable",
      },
    });

    const write503 = await fetch(`${brokenServer.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-audit",
        message: "Should fail trace persistence",
      }),
    });
    assert.equal(write503.status, 503);
    assert.deepEqual(await write503.json(), {
      error: {
        code: "REQUEST_TRACE_UNAVAILABLE",
        message: "Request trace is temporarily unavailable",
      },
    });
  } finally {
    await brokenServer.close();
  }
});

test("POST /chat emits 1 metadata-only JSON log line per persisted trace event without leaking payloads", async () => {
  const logLines: string[] = [];
  const logger = createTraceLogger({
    now: () => new Date("2026-12-17T05:25:00.000Z"),
    writeLine: (line) => logLines.push(line),
  });
  const server = await listen({
    strategies: new Map([["react", fakeStrategy("react", [])]]),
    logger,
  });

  try {
    const chatResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-logs",
        message: "CONFIDENTIAL_ALERT_QUERY_PAYLOAD",
        includeTrace: false,
      }),
    });
    assert.equal(chatResponse.status, 200);
    const chatBody = await chatResponse.json();

    const auditResponse = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(chatBody.requestId)}`,
    );
    assert.equal(auditResponse.status, 200);
    const auditBody = await auditResponse.json();

    assert.equal(logLines.length, auditBody.trace.length);
    for (const [index, line] of logLines.entries()) {
      assert.equal(line.includes("\n"), false);
      assert.doesNotMatch(
        line,
        /CONFIDENTIAL_ALERT_QUERY_PAYLOAD|deterministic answer|Consulta direta/,
      );
      assert.deepEqual(JSON.parse(line), {
        timestamp: "2026-12-17T05:25:00.000Z",
        requestId: chatBody.requestId,
        conversationId: chatBody.conversationId,
        sequence: auditBody.trace[index].sequence,
        node: auditBody.trace[index].node,
        type: auditBody.trace[index].type,
      });
    }

    logLines.length = 0;
    const failedResponse = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-logs",
        strategy: "invalid-strategy",
        message: "Should fail 422",
      }),
    });
    assert.equal(failedResponse.status, 422);
    assert.deepEqual(logLines, []);
  } finally {
    await server.close();
  }
});

test("GET /stats aggregates requests by default 24h and custom since window, enforces free=0 cost, counts runtime errors, and validates query", async () => {
  const requests = new SqliteRequestTraceStore(":memory:");
  let currentNow = new Date("2026-12-17T12:00:00.000Z");

  // Seed an older (>24h) paid request directly in SQLite to verify window filtering
  await requests.save({
    requestId: "req-older-than-24h",
    conversationId: "conv-old",
    userId: "operator-old",
    route: "react",
    status: "ok",
    createdAt: "2026-12-16T08:00:00.000Z",
    metrics: {
      llmCalls: 1,
      latencyMs: 900,
      historyMessages: 0,
      promptTokens: 50_000,
      modelUsed: "openai/gpt-4o",
      contextBreakdown: { instructions: 10, memories: 0, history: 0, userMessage: 5 },
    },
    trace: [{ sequence: 1, node: "response", type: "answer", content: "old" }],
  });

  let shouldFailStrategy = false;
  const variableStrategy: ReasoningStrategy = {
    name: "react",
    async run() {
      if (shouldFailStrategy) {
        throw new Error("unexpected runtime crash");
      }
      return {
        answer: "ok from free model",
        trace: [{ sequence: 1, node: "react", type: "answer", content: "ok from free model" }],
        metrics: {
          llmCalls: 1,
          latencyMs: 120,
          promptTokens: 500,
          modelUsed: "google/gemma-3-27b-it:free",
        },
      };
    },
  };
  const paidPlanStrategy: ReasoningStrategy = {
    name: "plan-and-execute",
    async run() {
      return {
        answer: "ok from paid model",
        trace: [{ sequence: 1, node: "plan-and-execute", type: "answer", content: "ok from paid model" }],
        metrics: {
          llmCalls: 3,
          latencyMs: 400,
          promptTokens: 10_000,
          modelUsed: "openai/gpt-4o-mini",
        },
      };
    },
  };

  const server = await listen({
    strategies: new Map([
      ["react", variableStrategy],
      ["plan-and-execute", paidPlanStrategy],
    ]),
    requests,
    now: () => currentNow,
  });

  try {
    // 1. Free model turn on react at 10:00Z (2h ago)
    currentNow = new Date("2026-12-17T10:00:00.000Z");
    const freeChat = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-1",
        strategy: "react",
        message: "Free model request",
      }),
    });
    assert.equal(freeChat.status, 200);

    // 2. Paid model turn on plan-and-execute at 11:30Z (30m ago)
    currentNow = new Date("2026-12-17T11:30:00.000Z");
    const paidChat = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-1",
        strategy: "plan-and-execute",
        message: "Paid model request",
      }),
    });
    assert.equal(paidChat.status, 200);

    // 3. Runtime 500 error on react at 11:50Z (10m ago)
    currentNow = new Date("2026-12-17T11:50:00.000Z");
    shouldFailStrategy = true;
    const failedChat = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: "operator-1",
        strategy: "react",
        message: "Failing runtime request",
      }),
    });
    assert.equal(failedChat.status, 500);
    const failedReqId = failedChat.headers.get("X-Request-Id");
    assert.ok(failedReqId);

    // GET /requests/:id still returns 404 for failed turns
    const failedLookup = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(failedReqId)}`,
    );
    assert.equal(failedLookup.status, 404);

    // Query GET /stats (defaults to since=24h at 12:00Z)
    currentNow = new Date("2026-12-17T12:00:00.000Z");
    const defaultStatsRes = await fetch(`${server.baseUrl}/stats`);
    assert.equal(defaultStatsRes.status, 200);
    const defaultStats = await defaultStatsRes.json();

    assert.equal(defaultStats.since, "24h");
    assert.equal(defaultStats.total, 3);
    assert.equal(defaultStats.errors, 1);
    assert.equal(defaultStats.tokens, 10_500);
    assert.equal(defaultStats.cost, 0.0015);
    assert.equal(typeof defaultStats.latencyMs.p50, "number");
    assert.equal(typeof defaultStats.latencyMs.p95, "number");
    assert.ok(defaultStats.latencyMs.p95 >= defaultStats.latencyMs.p50);

    assert.equal(defaultStats.byRoute.react.total, 2);
    assert.equal(defaultStats.byRoute.react.errors, 1);
    assert.equal(defaultStats.byRoute.react.tokens, 500);
    assert.equal(defaultStats.byRoute.react.cost, 0);
    assert.equal(defaultStats.byRoute["plan-and-execute"].total, 1);
    assert.equal(defaultStats.byRoute["plan-and-execute"].errors, 0);
    assert.equal(defaultStats.byRoute["plan-and-execute"].tokens, 10_000);
    assert.equal(defaultStats.byRoute["plan-and-execute"].cost, 0.0015);

    assert.equal(defaultStats.byModel["google/gemma-3-27b-it:free"].total, 1);
    assert.equal(defaultStats.byModel["google/gemma-3-27b-it:free"].cost, 0);
    assert.equal(defaultStats.byModel["openai/gpt-4o-mini"].total, 1);
    assert.equal(defaultStats.byModel["openai/gpt-4o-mini"].cost, 0.0015);
    assert.equal(defaultStats.byModel.unknown.total, 1);
    assert.equal(defaultStats.byModel.unknown.errors, 1);

    // Query GET /stats?since=1h (excludes 10:00Z free turn)
    const oneHourRes = await fetch(`${server.baseUrl}/stats?since=1h`);
    assert.equal(oneHourRes.status, 200);
    const oneHourStats = await oneHourRes.json();
    assert.equal(oneHourStats.since, "1h");
    assert.equal(oneHourStats.total, 2);
    assert.equal(oneHourStats.errors, 1);
    assert.equal(oneHourStats.tokens, 10_000);

    // Invalid since query returns 400
    const badSinceRes = await fetch(`${server.baseUrl}/stats?since=invalid`);
    assert.equal(badSinceRes.status, 400);
    const badSinceBody = await badSinceRes.json();
    assert.equal(Array.isArray(badSinceBody.issues), true);
  } finally {
    await server.close();
    requests.close();
  }
});

test("CORS middleware answers OPTIONS preflight with 204 and exposes X-Request-Id across routes", async () => {
  const reactStrategy: ReasoningStrategy = {
    name: "react",
    async run(): Promise<StrategyResult> {
      return {
        answer: "Alertas verificados.",
        trace: [
          {
            sequence: 1,
            node: "react",
            type: "answer",
            content: "Alertas verificados.",
          },
        ],
        metrics: {
          llmCalls: 1,
          latencyMs: 20,
          promptTokens: 50,
          modelUsed: "openai/gpt-4o-mini",
        },
      };
    },
  };

  const server = await listen({
    strategies: new Map([["react", reactStrategy]]),
    logger: { logTrace: () => {} },
  });

  try {
    const preflight = await fetch(`${server.baseUrl}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(
      preflight.headers.get("Access-Control-Allow-Methods") ?? "",
      /POST/,
    );
    assert.match(
      preflight.headers.get("Access-Control-Expose-Headers") ?? "",
      /X-Request-Id/i,
    );

    const chatRes = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        userId: "war-room-user",
        message: "Ping",
      }),
    });
    assert.equal(chatRes.status, 200);
    assert.equal(chatRes.headers.get("Access-Control-Allow-Origin"), "*");
    assert.match(
      chatRes.headers.get("Access-Control-Expose-Headers") ?? "",
      /X-Request-Id/i,
    );
    const body = await chatRes.json();

    const traceRes = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(body.requestId)}`,
      {
        headers: { Origin: "http://localhost:5173" },
      },
    );
    assert.equal(traceRes.status, 200);
    assert.equal(traceRes.headers.get("Access-Control-Allow-Origin"), "*");
  } finally {
    await server.close();
  }
});

test("POST /chat returns 202 pending_approval when requireApproval=true intercepts mutating tool and POST /chat/approvals/:id resolves approve/deny", async () => {
  const mutatingStrategy: ReasoningStrategy = {
    name: "react",
    async run(): Promise<StrategyResult> {
      return {
        answer: "Aguardando aprovação humana.",
        trace: [
          {
            sequence: 1,
            node: "react",
            type: "action",
            action: {
              tool: "open_incident",
              args: {
                service: "checkout-api",
                severity: "sev1",
                title: "Falha crítica no pagamento",
              },
            },
          },
          {
            sequence: 2,
            node: "react",
            type: "answer",
            content: "Aguardando aprovação humana.",
          },
        ],
        metrics: {
          llmCalls: 1,
          latencyMs: 40,
          promptTokens: 120,
          modelUsed: "openai/gpt-4o-mini",
        },
      };
    },
  };

  let executedMutations = 0;
  const server = await listen({
    strategies: new Map([["react", mutatingStrategy]]),
    logger: { logTrace: () => {} },
    executeApprovalMutation: async (tool, args) => {
      executedMutations += 1;
      return {
        resultJson: JSON.stringify({ id: 77, tool, args }),
        humanAnswer: "Incidente #77 aberto com aprovação da War Room.",
      };
    },
  });

  try {
    // 1. Fluxo 202 + Aprovar
    const pendingRes = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: "operator-1",
        message: "Abra incidente sev1 para checkout-api",
        requireApproval: true,
      }),
    });
    assert.equal(pendingRes.status, 202);
    const pendingBody = await pendingRes.json();
    assert.equal(pendingBody.status, "pending_approval");
    assert.ok(pendingBody.approvalId);
    assert.equal(pendingBody.action.tool, "open_incident");
    assert.equal(executedMutations, 0);

    // Antes da decisão, GET /requests/:id ainda não está concluído (404)
    const beforeDecisionTrace = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(pendingBody.requestId)}`,
    );
    assert.equal(beforeDecisionTrace.status, 404);

    // Aprovar
    const approveRes = await fetch(
      `${server.baseUrl}/chat/approvals/${encodeURIComponent(pendingBody.approvalId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "operator-1",
          decision: "approve",
        }),
      },
    );
    assert.equal(approveRes.status, 200);
    const approveBody = await approveRes.json();
    assert.equal(approveBody.status, "approved");
    assert.match(approveBody.answer, /#77/);
    assert.equal(executedMutations, 1);

    // Agora o trace completo está persistido e consultável por "Ver raciocínio"
    const afterDecisionTrace = await fetch(
      `${server.baseUrl}/requests/${encodeURIComponent(pendingBody.requestId)}`,
    );
    assert.equal(afterDecisionTrace.status, 200);
    const traceRecord = await afterDecisionTrace.json();
    assert.equal(traceRecord.trace.at(-1)?.type, "answer");

    // Cliques duplicados retornam 409 Conflict
    const duplicateRes = await fetch(
      `${server.baseUrl}/chat/approvals/${encodeURIComponent(pendingBody.approvalId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "operator-1",
          decision: "deny",
        }),
      },
    );
    assert.equal(duplicateRes.status, 409);

    // 2. Fluxo 202 + Negar (não executa mutação)
    const secondPendingRes = await fetch(`${server.baseUrl}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: "operator-1",
        conversationId: pendingBody.conversationId,
        message: "Abra outro incidente sev1",
        requireApproval: true,
      }),
    });
    assert.equal(secondPendingRes.status, 202);
    const secondPending = await secondPendingRes.json();

    const denyRes = await fetch(
      `${server.baseUrl}/chat/approvals/${encodeURIComponent(secondPending.approvalId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "operator-1",
          decision: "deny",
        }),
      },
    );
    assert.equal(denyRes.status, 200);
    const denyBody = await denyRes.json();
    assert.equal(denyBody.status, "denied");
    assert.equal(executedMutations, 1);

    // 3. Approval inexistente -> 404
    const missingRes = await fetch(
      `${server.baseUrl}/chat/approvals/unknown-id`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: "operator-1",
          decision: "approve",
        }),
      },
    );
    assert.equal(missingRes.status, 404);
  } finally {
    await server.close();
  }
});
