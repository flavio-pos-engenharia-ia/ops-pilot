import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  ReasoningStrategy,
  StrategyInput,
  StrategyResult,
} from "../agents/types.js";
import type { MemoryStore } from "../memory/memory-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { SqliteRequestTraceStore } from "../store/sqlite-request-trace-store.js";
import { ChatService } from "./chat-service.js";

const memoryStore: MemoryStore = {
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

const idleLearningReflector = {
  async reflect() {},
};

const unavailableSummarizer = {
  async summarize() {
    throw new Error("Unexpected conversation summarization");
  },
};

async function directRouter() {
  return { parsed: { route: "react", reason: "Consulta direta." }, promptTokens: 0 };
}

function fakeStrategy(inputs: StrategyInput[]): ReasoningStrategy {
  return {
    name: "react",
    async run(input): Promise<StrategyResult> {
      inputs.push(input);
      const answer = `answer-${inputs.length}`;
      return {
        answer,
        trace: [{ node: "react", type: "answer", sequence: 1, content: answer }],
        metrics: { llmCalls: 1, latencyMs: 1, promptTokens: null },
      };
    },
  };
}

test("chat service resumes a conversation after the store and service are recreated", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-conversation-"));
  const databasePath = join(directory, "chat.db");
  let conversations = new SqliteConversationStore(databasePath);

  try {
    const firstInputs: StrategyInput[] = [];
    const firstService = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy(firstInputs)]]),
      conversations,
      memory: memoryStore,
      summarizer: unavailableSummarizer,
      learningReflector: idleLearningReflector,
    });
    const firstResult = await firstService.execute({
      userId: "user-a",
      message: "Initial request",
    });
    const conversationId = firstResult.conversationId;

    conversations.close();
    conversations = new SqliteConversationStore(databasePath);

    const resumedInputs: StrategyInput[] = [];
    const resumedService = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy(resumedInputs)]]),
      conversations,
      memory: memoryStore,
      summarizer: unavailableSummarizer,
      learningReflector: idleLearningReflector,
    });
    const resumedResult = await resumedService.execute({
      userId: "user-a",
      message: "Continue after restart",
      conversationId,
    });

    assert.equal(resumedResult.conversationId, conversationId);
    assert.equal(resumedResult.metrics.historyMessages, 2);
    assert.match(resumedInputs[0]?.question ?? "", /user: Initial request/);
    assert.match(resumedInputs[0]?.question ?? "", /assistant: answer-1/);
  } finally {
    conversations.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("chat service reloads the committed summary after restarting without resummarizing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-summary-restart-"));
  const databasePath = join(directory, "chat.db");
  let conversations = new SqliteConversationStore(databasePath);
  try {
    const conversationId = await conversations.create();
    for (let index = 1; index <= 16; index += 1) {
      await conversations.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `history-${index}`,
      );
    }

    let summarizeCalls = 0;
    const summarizer = {
      async summarize() {
        summarizeCalls += 1;
        return { summary: "Persisted decisions and pending work.", promptTokens: 9 };
      },
    };
    const firstInputs: StrategyInput[] = [];
    const firstService = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy(firstInputs)]]),
      conversations,
      memory: memoryStore,
      summarizer,
    });

    const firstResult = await firstService.execute({
      userId: "user-a",
      message: "First request after the history grew",
      conversationId,
    });

    assert.equal(summarizeCalls, 1);
    assert.equal(firstResult.metrics.historyMessages, 8);
    assert.deepEqual(firstResult.trace.map(({ type }) => type), ["summarize", "context", "route", "answer"]);

    conversations.close();
    conversations = new SqliteConversationStore(databasePath);
    const resumedInputs: StrategyInput[] = [];
    const resumedService = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy(resumedInputs)]]),
      conversations,
      memory: memoryStore,
      summarizer,
    });

    const resumedResult = await resumedService.execute({
      userId: "user-a",
      message: "Continue after service restart",
      conversationId,
    });

    assert.equal(summarizeCalls, 1);
    assert.equal(resumedResult.metrics.historyMessages, 8);
    assert.match(resumedInputs[0]?.question ?? "", /Persisted decisions and pending work/);
    assert.deepEqual(resumedResult.trace.map(({ type }) => type), ["context", "route", "answer"]);
    assert.deepEqual(await conversations.getSummary(conversationId), {
      conversationId,
      summary: "Persisted decisions and pending work.",
      summarizedThroughMessageId: 8,
    });
  } finally {
    conversations.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("chat service retries a failed summary without advancing its checkpoint", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    for (let index = 1; index <= 16; index += 1) {
      await conversations.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `history-${index}`,
      );
    }

    const failingService = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy([])]]),
      conversations,
      memory: memoryStore,
      summarizer: {
        async summarize() {
          throw new Error("model temporarily unavailable");
        },
      },
    });
    await assert.rejects(
      failingService.execute({
        userId: "user-a",
        message: "First attempt",
        conversationId,
      }),
    );
    assert.equal(await conversations.getSummary(conversationId), null);

    let retryCalls = 0;
    const retryService = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy([])]]),
      conversations,
      memory: memoryStore,
      summarizer: {
        async summarize() {
          retryCalls += 1;
          return { summary: "Recovered summary.", promptTokens: 4 };
        },
      },
    });
    const retryResult = await retryService.execute({
      userId: "user-a",
      message: "Retry the same batch",
      conversationId,
    });

    assert.equal(retryCalls, 1);
    assert.deepEqual(await conversations.getSummary(conversationId), {
      conversationId,
      summary: "Recovered summary.",
      summarizedThroughMessageId: 8,
    });
    assert.deepEqual(retryResult.trace.map(({ type }) => type), ["summarize", "context", "route", "answer"]);
  } finally {
    conversations.close();
  }
});

test("concurrent stale summary writes emit one committed summarize event", async () => {
  const conversations = new SqliteConversationStore(":memory:");
  try {
    const conversationId = await conversations.create();
    for (let index = 1; index <= 16; index += 1) {
      await conversations.append(
        conversationId,
        index % 2 === 0 ? "assistant" : "user",
        `history-${index}`,
      );
    }

    let summarizeCalls = 0;
    let releaseSummaries!: () => void;
    let resolveBothStarted!: () => void;
    const bothStarted = new Promise<void>((resolve) => {
      resolveBothStarted = resolve;
    });
    const summariesReleased = new Promise<void>((resolve) => {
      releaseSummaries = resolve;
    });
    const summarizer = {
      async summarize() {
        const callNumber = ++summarizeCalls;
        if (summarizeCalls === 2) {
          resolveBothStarted();
        }
        await summariesReleased;
        return { summary: `Concurrent summary ${callNumber}.`, promptTokens: 3 };
      },
    };
    const service = new ChatService({
      router: directRouter,
      strategies: new Map([["react", fakeStrategy([])]]),
      conversations,
      memory: memoryStore,
      summarizer,
    });
    const first = service.execute({
      userId: "user-a",
      message: "Concurrent request one",
      conversationId,
    });
    const second = service.execute({
      userId: "user-a",
      message: "Concurrent request two",
      conversationId,
    });
    await bothStarted;
    releaseSummaries();
    const results = await Promise.all([first, second]);

    assert.equal(summarizeCalls, 2);
    assert.equal(
      results.flatMap(({ trace }) => trace).filter(({ type }) => type === "summarize")
        .length,
      1,
    );
    assert.equal(
      results.reduce((total, result) => total + result.metrics.llmCalls, 0),
      6,
    );
    assert.equal(
      (await conversations.getSummary(conversationId))
        ?.summarizedThroughMessageId,
      8,
    );
  } finally {
    conversations.close();
  }
});

test("chat service persists request metrics and ordered trace across SQLite store restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "opspilot-trace-restart-"));
  const databasePath = join(directory, "opspilot.db");
  const conversations = new SqliteConversationStore(databasePath);
  let requests = new SqliteRequestTraceStore(databasePath);

  try {
    const service = new ChatService({
      primaryModel: "openai/gpt-4o-mini",
      router: directRouter,
      strategies: new Map([["react", fakeStrategy([])]]),
      conversations,
      requests,
      memory: memoryStore,
      summarizer: unavailableSummarizer,
      learningReflector: idleLearningReflector,
    });
    const result = await service.execute({
      userId: "operator-restart",
      message: "Persist trace across restart",
    });

    conversations.close();
    requests.close();

    requests = new SqliteRequestTraceStore(databasePath);
    const reloaded = await requests.getById(result.requestId);
    assert.ok(reloaded);
    assert.equal(reloaded.requestId, result.requestId);
    assert.equal(reloaded.conversationId, result.conversationId);
    assert.equal(reloaded.userId, "operator-restart");
    assert.equal(reloaded.route, "react");
    assert.equal(reloaded.status, "ok");
    assert.deepEqual(reloaded.metrics, result.metrics);
    assert.deepEqual(reloaded.trace, result.trace);
  } finally {
    requests.close();
    await rm(directory, { recursive: true, force: true });
  }
});
